import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compareCorridorRoutes,
  computePredictiveRiskZones,
  createHazardRecord,
  getHazardRepairLogs,
  getLiveAnalytics,
  listHazards,
  normalizeStatus,
  toggleHazardConfirmation,
  updateHazardRepair,
  type HazardCategory,
  type HazardSeverity,
} from './server/db.ts';
import {
  bootstrapFirstAdmin,
  getAdminAuthStatus,
  issueAdminToken,
  verifyAdminCredentials,
  verifyAdminToken,
} from './server/auth.ts';
import { detectHazardFromImage, processVoiceReport } from './server/ai.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('trust proxy', 1);
app.use(express.json({ limit: '6mb' }));

// Security response headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function getClientId(req: express.Request): string {
  const raw = req.header('X-Client-Id') || '';
  return raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'anonymous-browser';
}

function parseAiError(err: unknown): { status: number; message: string } {
  const e = err as Error & { statusCode?: number; status?: number };
  const msg = e?.message || 'AI request failed.';
  if (e?.statusCode) return { status: e.statusCode, message: msg };
  if (msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID') || msg.includes('403')) {
    return { status: 403, message: 'Gemini API key rejected or missing. Please verify GEMINI_API_KEY in Settings > Secrets.' };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return { status: 429, message: 'Gemini API quota exceeded. Please try again shortly.' };
  }
  return { status: 500, message: msg };
}

// ---------------------------------------------------------------------------
// Public & Citizen Hazard API Routes
// ---------------------------------------------------------------------------
app.get('/api/hazards', (req, res) => {
  const clientId = getClientId(req);
  const hazards = listHazards(clientId);
  res.json({
    hazards,
    riskZones: computePredictiveRiskZones(hazards),
    analytics: getLiveAnalytics(hazards),
  });
});

app.post('/api/hazards', (req, res) => {
  try {
    const body = req.body as Record<string, unknown>;
    const validCategories: HazardCategory[] = ['pothole', 'streetlight', 'waterlogging', 'speedbreaker', 'footpath'];
    const validSeverities: HazardSeverity[] = ['low', 'medium', 'critical'];

    const category = validCategories.includes(body.category as HazardCategory)
      ? (body.category as HazardCategory)
      : 'pothole';
    const severity = validSeverities.includes(body.severity as HazardSeverity)
      ? (body.severity as HazardSeverity)
      : 'medium';

    const title = String(body.title || '').trim().slice(0, 140);
    const location = String(body.location || '').trim().slice(0, 180);
    const ward = String(body.ward || 'Bellandur (Ward 150)').trim().slice(0, 80);
    const description = String(body.description || '').trim().slice(0, 600);
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    const x = Number(body.x ?? 520);
    const y = Number(body.y ?? 340);

    if (!title || !location || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid title, location, and GPS coordinates are required.' });
      return;
    }

    const hazard = createHazardRecord({
      title,
      category,
      severity,
      location,
      ward,
      lat,
      lng,
      x: Number.isFinite(x) ? x : 520,
      y: Number.isFinite(y) ? y : 340,
      description: description || 'Community hazard flagged for commuter safety.',
      image: typeof body.image === 'string' ? body.image : undefined,
      reporter: typeof body.reporter === 'string' && body.reporter.trim() ? body.reporter.trim().slice(0, 50) : 'You (Citizen)',
      aiSuggested: Boolean(body.aiSuggested),
      aiConfidence: typeof body.aiConfidence === 'number' ? Math.round(body.aiConfidence) : null,
      aiLabel: typeof body.aiLabel === 'string' ? body.aiLabel.slice(0, 140) : null,
      aiConfirmedByUser: Boolean(body.aiConfirmedByUser),
      voiceLanguage: typeof body.voiceLanguage === 'string' ? body.voiceLanguage.slice(0, 32) : null,
      voiceTranscript: typeof body.voiceTranscript === 'string' ? body.voiceTranscript.slice(0, 400) : null,
      clientId: getClientId(req),
    });

    const allHazards = listHazards(getClientId(req));
    res.status(201).json({
      hazard,
      hazards: allHazards,
      riskZones: computePredictiveRiskZones(allHazards),
      analytics: getLiveAnalytics(allHazards),
    });
  } catch (err) {
    console.error('Create hazard failed:', err);
    res.status(500).json({ error: 'Failed to save hazard report.' });
  }
});

app.post('/api/hazards/:id/confirm', (req, res) => {
  const clientId = getClientId(req);
  const result = toggleHazardConfirmation(req.params.id, clientId);
  if (!result) {
    res.status(404).json({ error: 'Hazard not found.' });
    return;
  }
  const allHazards = listHazards(clientId);
  res.json({
    ...result,
    hazards: allHazards,
    riskZones: computePredictiveRiskZones(allHazards),
    analytics: getLiveAnalytics(allHazards),
  });
});

app.get('/api/hazards/:id/logs', (req, res) => {
  res.json({ logs: getHazardRepairLogs(req.params.id) });
});

// Citizen escalation for verified hazards (changes status verified -> assigned without allowing evidence forgery)
app.post('/api/hazards/:id/escalate', (req, res) => {
  const clientId = getClientId(req);
  const existing = listHazards(clientId).find((h) => h.id === req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Hazard not found.' });
    return;
  }
  if (existing.status === 'resolved' || existing.status === 'in_progress') {
    res.status(409).json({ error: 'Repair work is already underway or resolved.' });
    return;
  }
  const updated = updateHazardRepair({
    hazardId: req.params.id,
    status: 'assigned',
    notes: 'Community escalated to BBMP Mahadevapura engineering desk.',
    assignedCrew: existing.assignedCrew || 'BBMP Triage Queue',
    actor: 'Community Escalation',
    clientId,
  });
  const allHazards = listHazards(clientId);
  res.json({
    hazard: updated,
    hazards: allHazards,
    riskZones: computePredictiveRiskZones(allHazards),
    analytics: getLiveAnalytics(allHazards),
  });
});

// ---------------------------------------------------------------------------
// Predictive Risk Zones, Smart Alternative Routes & Live Analytics
// ---------------------------------------------------------------------------
app.get('/api/risk-zones', (_req, res) => {
  res.json({ riskZones: computePredictiveRiskZones() });
});

app.get('/api/routes/compare', (req, res) => {
  const fromKey = String(req.query.from || 'marathahalli');
  const toKey = String(req.query.to || 'iblu');
  res.json({ routes: compareCorridorRoutes(fromKey, toKey) });
});

app.get('/api/analytics', (_req, res) => {
  res.json({ analytics: getLiveAnalytics() });
});

// ---------------------------------------------------------------------------
// Gemini Vision & Voice Reporting Routes
// ---------------------------------------------------------------------------
app.post('/api/ai/detect-hazard', async (req, res) => {
  try {
    const body = req.body as { imageDataUrl?: string };
    const dataUrl = String(body.imageDataUrl || '').trim();
    const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      res.status(400).json({ error: 'Please upload a valid JPEG, PNG, or WebP road photograph.' });
      return;
    }
    const [, mimeType, base64Data] = match;
    if (base64Data.length > 5_200_000) {
      res.status(413).json({ error: 'Photo exceeds 4MB upload limit. Please choose a smaller image.' });
      return;
    }

    const analysis = await detectHazardFromImage(base64Data, mimeType);
    res.json({ analysis });
  } catch (err) {
    console.error('AI vision error:', err);
    const { status, message } = parseAiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/ai/voice-report', async (req, res) => {
  try {
    const body = req.body as {
      audioDataUrl?: string;
      spokenText?: string;
      preferredLanguage?: 'kn-IN' | 'en-IN';
    };

    let audioBase64: string | undefined;
    let audioMimeType: string | undefined;

    if (body.audioDataUrl) {
      const match = String(body.audioDataUrl).match(/^data:(audio\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/i);
      if (!match) {
        res.status(400).json({ error: 'Invalid audio recording payload.' });
        return;
      }
      audioMimeType = match[1];
      audioBase64 = match[2];
    }

    const result = await processVoiceReport({
      audioBase64,
      audioMimeType,
      spokenText: typeof body.spokenText === 'string' ? body.spokenText.slice(0, 600) : undefined,
      preferredLanguage: body.preferredLanguage === 'kn-IN' ? 'kn-IN' : 'en-IN',
    });

    res.json({ voiceReport: result });
  } catch (err) {
    console.error('AI voice report error:', err);
    const { status, message } = parseAiError(err);
    res.status(status).json({ error: message });
  }
});

// ---------------------------------------------------------------------------
// Admin Authentication & Authorized Repair Tracking Routes
// ---------------------------------------------------------------------------
app.get('/api/admin/status', (req, res) => {
  const status = getAdminAuthStatus();
  const session = verifyAdminToken(req.header('Authorization'));
  res.json({
    ...status,
    authenticated: Boolean(session),
    adminEmail: session?.sub || null,
  });
});

app.post('/api/admin/bootstrap', (req, res) => {
  const body = req.body as { email?: string; password?: string };
  const result = bootstrapFirstAdmin(String(body.email || ''), String(body.password || ''));
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const cleanEmail = String(body.email || '').trim().toLowerCase();
  const token = issueAdminToken(cleanEmail);
  res.status(201).json({ token, adminEmail: cleanEmail });
});

app.post('/api/admin/login', (req, res) => {
  const body = req.body as { email?: string; password?: string };
  const check = verifyAdminCredentials(String(body.email || ''), String(body.password || ''));
  if (!check.ok || !check.adminEmail) {
    res.status(401).json({ error: check.error || 'Authentication failed.' });
    return;
  }
  const token = issueAdminToken(check.adminEmail);
  res.json({ token, adminEmail: check.adminEmail });
});

app.post('/api/hazards/:id/repair', (req, res) => {
  const session = verifyAdminToken(req.header('Authorization'));
  if (!session) {
    res.status(401).json({ error: 'Authorized municipal admin sign-in required to update repair tracking or upload evidence.' });
    return;
  }

  const body = req.body as {
    status?: string;
    notes?: string;
    afterImage?: string | null;
    assignedCrew?: string | null;
  };
  const nextStatus = normalizeStatus(String(body.status || 'in_progress'));
  const clientId = getClientId(req);

  const updated = updateHazardRepair({
    hazardId: req.params.id,
    status: nextStatus,
    notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : undefined,
    afterImage: body.afterImage,
    assignedCrew: typeof body.assignedCrew === 'string' ? body.assignedCrew.slice(0, 100) : undefined,
    actor: `Admin (${session.sub})`,
    clientId,
  });

  if (!updated) {
    res.status(404).json({ error: 'Hazard not found.' });
    return;
  }

  const allHazards = listHazards(clientId);
  res.json({
    hazard: updated,
    logs: getHazardRepairLogs(req.params.id),
    hazards: allHazards,
    riskZones: computePredictiveRiskZones(allHazards),
    analytics: getLiveAnalytics(allHazards),
  });
});

// ---------------------------------------------------------------------------
// Vite Dev Middleware or Static Production Build
// ---------------------------------------------------------------------------
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        next();
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SafeRoute server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SafeRoute server:', err);
  process.exit(1);
});
