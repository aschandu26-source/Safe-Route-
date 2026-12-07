import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type HazardCategory =
  | 'pothole'
  | 'streetlight'
  | 'waterlogging'
  | 'speedbreaker'
  | 'footpath';

export type HazardSeverity = 'low' | 'medium' | 'critical';

export type HazardStatus =
  | 'reported'
  | 'verified'
  | 'assigned'
  | 'in_progress'
  | 'resolved';

export interface HazardRecord {
  id: string;
  title: string;
  category: HazardCategory;
  severity: HazardSeverity;
  severityScore: number;
  location: string;
  ward: string;
  lat: number;
  lng: number;
  x: number;
  y: number;
  createdAtMs: number;
  timestamp: string;
  createdOrder: number;
  reporter: string;
  confirmations: number;
  upvotedByUser: boolean;
  status: HazardStatus;
  description: string;
  image: string;
  afterImage: string | null;
  repairNotes: string | null;
  assignedCrew: string | null;
  resolvedAtMs: number | null;
  aiSuggested: boolean;
  aiConfidence: number | null;
  aiLabel: string | null;
  aiConfirmedByUser: boolean;
  voiceLanguage: string | null;
  voiceTranscript: string | null;
}

export interface RepairLogRecord {
  id: number;
  hazardId: string;
  status: HazardStatus;
  notes: string;
  evidenceImage: string | null;
  assignedCrew: string | null;
  actor: string;
  createdAtMs: number;
}

export interface RouteNode {
  key: string;
  name: string;
  x: number;
  y: number;
  lat: number;
  lng: number;
}

export const VERIFICATION_THRESHOLD = 5;

export const ROUTE_NODES: Record<string, RouteNode> = {
  marathahalli: { key: 'marathahalli', name: 'Marathahalli Bridge', x: 520, y: 118, lat: 12.9569, lng: 77.7011 },
  kundalahalli: { key: 'kundalahalli', name: 'Kundalahalli Gate', x: 820, y: 118, lat: 12.9571, lng: 77.7165 },
  spicegarden: { key: 'spicegarden', name: 'Spice Garden Bus Stop', x: 705, y: 185, lat: 12.9522, lng: 77.7095 },
  munnekollal: { key: 'munnekollal', name: 'Munnekollal Cross', x: 650, y: 225, lat: 12.9488, lng: 77.7072 },
  kadubeesanahalli: { key: 'kadubeesanahalli', name: 'Kadubeesanahalli', x: 520, y: 335, lat: 12.9412, lng: 77.6989 },
  cessna: { key: 'cessna', name: 'Cessna Business Park', x: 670, y: 365, lat: 12.9395, lng: 77.7025 },
  bellandur: { key: 'bellandur', name: 'Bellandur Lake Gate', x: 335, y: 395, lat: 12.9335, lng: 77.6752 },
  ecospace: { key: 'ecospace', name: 'RMZ Ecospace', x: 590, y: 475, lat: 12.9278, lng: 77.6852 },
  prestige: { key: 'prestige', name: 'Prestige Tech Park', x: 740, y: 488, lat: 12.9369, lng: 77.6998 },
  iblu: { key: 'iblu', name: 'Iblur Junction', x: 310, y: 605, lat: 12.9194, lng: 77.6652 },
};

const CORRIDOR_ZONES = [
  { id: 'ZONE-MRH', name: 'Marathahalli Bridge Ramp', ward: 'Marathahalli (Ward 85)', x: 510, y: 145, lat: 12.9562, lng: 77.7011 },
  { id: 'ZONE-KND', name: 'Kundalahalli Signal Junction', ward: 'Doddanekundi (Ward 85)', x: 800, y: 125, lat: 12.9571, lng: 77.7165 },
  { id: 'ZONE-MNK', name: 'Munnekollal & School Zone', ward: 'Marathahalli (Ward 85)', x: 655, y: 225, lat: 12.9488, lng: 77.7072 },
  { id: 'ZONE-KDB', name: 'Kadubeesanahalli Underpass', ward: 'Doddanekundi (Ward 85)', x: 535, y: 345, lat: 12.9412, lng: 77.6989 },
  { id: 'ZONE-BLR', name: 'Bellandur Lake North Bund', ward: 'Bellandur (Ward 150)', x: 350, y: 435, lat: 12.9315, lng: 77.6744 },
  { id: 'ZONE-ECO', name: 'RMZ Ecospace Flyover Stretch', ward: 'Bellandur (Ward 150)', x: 550, y: 495, lat: 12.9278, lng: 77.6852 },
  { id: 'ZONE-PTP', name: 'Prestige Tech Park Frontage', ward: 'Bellandur (Ward 150)', x: 750, y: 465, lat: 12.9369, lng: 77.6998 },
  { id: 'ZONE-IBL', name: 'Iblur Loop & Sarjapur Slip Rd', ward: 'HSR Sector 2 (Ward 174)', x: 325, y: 600, lat: 12.9194, lng: 77.6652 },
];

const DEFAULT_IMAGES: Record<HazardCategory, string> = {
  pothole: './src/assets/images/hazard_pothole_orr_1796640466722.jpg',
  streetlight: './src/assets/images/hazard_dark_zone_1796640467347.jpg',
  waterlogging: './src/assets/images/hazard_waterlogging_1796640467575.jpg',
  speedbreaker: './src/assets/images/hazard_speedbreaker_1796640468440.jpg',
  footpath: './src/assets/images/hazard_footpath_1796640468461.jpg',
};

const dataDir = path.resolve(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'saferoute.sqlite');

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS hazards (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    severity TEXT NOT NULL,
    severity_score REAL NOT NULL,
    location TEXT NOT NULL,
    ward TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    created_at_ms INTEGER NOT NULL,
    created_order INTEGER NOT NULL,
    reporter TEXT NOT NULL,
    confirmations INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'reported',
    description TEXT NOT NULL,
    before_image TEXT NOT NULL,
    after_image TEXT,
    repair_notes TEXT,
    assigned_crew TEXT,
    resolved_at_ms INTEGER,
    ai_suggested INTEGER NOT NULL DEFAULT 0,
    ai_confidence REAL,
    ai_label TEXT,
    ai_confirmed_by_user INTEGER NOT NULL DEFAULT 0,
    voice_language TEXT,
    voice_transcript TEXT
  );

  CREATE TABLE IF NOT EXISTS hazard_confirmations (
    hazard_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL,
    PRIMARY KEY (hazard_id, client_id),
    FOREIGN KEY (hazard_id) REFERENCES hazards(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS repair_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hazard_id TEXT NOT NULL,
    status TEXT NOT NULL,
    notes TEXT NOT NULL,
    evidence_image TEXT,
    assigned_crew TEXT,
    actor TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL,
    FOREIGN KEY (hazard_id) REFERENCES hazards(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS admin_credentials (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL
  );
`);

export function sanitizeImageValue(raw: unknown, fallbackCategory: HazardCategory = 'pothole'): string {
  const fallback = DEFAULT_IMAGES[fallbackCategory] || DEFAULT_IMAGES.pothole;
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith('./src/assets/images/') && !trimmed.includes('..')) {
    return trimmed;
  }

  const dataUrlPattern = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
  if (dataUrlPattern.test(trimmed) && trimmed.length <= 4 * 1024 * 1024) {
    return trimmed;
  }

  return fallback;
}

export function sanitizeOptionalImageValue(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('./src/assets/images/') && !trimmed.includes('..')) {
    return trimmed;
  }
  const dataUrlPattern = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
  if (dataUrlPattern.test(trimmed) && trimmed.length <= 4 * 1024 * 1024) {
    return trimmed;
  }
  return null;
}

export function normalizeStatus(raw: string): HazardStatus {
  if (raw === 'forwarded') return 'assigned';
  if (
    raw === 'reported' ||
    raw === 'verified' ||
    raw === 'assigned' ||
    raw === 'in_progress' ||
    raw === 'resolved'
  ) {
    return raw;
  }
  return 'reported';
}

export function formatRelativeTime(createdAtMs: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - createdAtMs) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin} min${diffMin === 1 ? '' : 's'} ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hr${diffHr === 1 ? '' : 's'} ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`;
}

function seedInitialHazardsIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM hazards').get() as { cnt: number };
  if (countRow && countRow.cnt > 0) return;

  const now = Date.now();
  const min = 60_000;
  const hr = 60 * min;

  const seeds = [
    {
      id: 'HZ-1041',
      title: 'Deep cratered pothole on ORR Service Road',
      category: 'pothole',
      severity: 'critical',
      severityScore: 9.4,
      location: 'ORR Service Rd, near Marathahalli Bridge Bus Bay',
      ward: 'Marathahalli (Ward 85)',
      lat: 12.9562,
      lng: 77.7011,
      x: 488,
      y: 158,
      createdAtMs: now - 18 * min,
      createdOrder: 100,
      reporter: 'Ananya R.',
      confirmations: 8,
      status: 'verified',
      description: 'Water-filled asphalt collapse spanning nearly 1.2m across the left two-wheeler lane right after the bridge ramp.',
      image: './src/assets/images/hazard_pothole_orr_1796640466722.jpg',
      afterImage: null,
      repairNotes: null,
      assignedCrew: null,
      resolvedAtMs: null,
    },
    {
      id: 'HZ-1042',
      title: 'Zero street lighting along Bellandur Lake bend',
      category: 'streetlight',
      severity: 'critical',
      severityScore: 9.1,
      location: 'Bellandur Lake Road, North Bund Stretch',
      ward: 'Bellandur (Ward 150)',
      lat: 12.9315,
      lng: 77.6744,
      x: 335,
      y: 455,
      createdAtMs: now - 42 * min,
      createdOrder: 99,
      reporter: 'Karthik M.',
      confirmations: 11,
      status: 'assigned',
      description: 'Seven consecutive LED poles offline since Tuesday evening, creating a 350m pitch-dark blind curve for evening commuters.',
      image: './src/assets/images/hazard_dark_zone_1796640467347.jpg',
      afterImage: null,
      repairNotes: 'BESCOM Electrical Maintenance Unit #14 assigned for feeder cable restoration.',
      assignedCrew: 'BESCOM East Crew-14',
      resolvedAtMs: null,
    },
    {
      id: 'HZ-1043',
      title: 'Overflowing storm drain & lane flooding',
      category: 'waterlogging',
      severity: 'critical',
      severityScore: 8.9,
      location: 'Kadubeesanahalli Underpass Entry, ORR East Service Rd',
      ward: 'Doddanekundi (Ward 85)',
      lat: 12.9412,
      lng: 77.6989,
      x: 552,
      y: 358,
      createdAtMs: now - 1 * hr,
      createdOrder: 98,
      reporter: 'Deepak N.',
      confirmations: 6,
      status: 'in_progress',
      description: 'Open culvert grate is choked with silt, leaving 8 inches of murky standing water across the service road entry.',
      image: './src/assets/images/hazard_waterlogging_1796640467575.jpg',
      afterImage: null,
      repairNotes: 'BBMP Stormwater Drain desilting jetting crew on site clearing grate.',
      assignedCrew: 'BBMP SWD Unit-03',
      resolvedAtMs: null,
    },
    {
      id: 'HZ-1044',
      title: 'Unmarked concrete speed hump outside school gate',
      category: 'speedbreaker',
      severity: 'medium',
      severityScore: 7.4,
      location: 'Munnekollal Cross Rd, New Horizon School Zone',
      ward: 'Marathahalli (Ward 85)',
      lat: 12.9488,
      lng: 77.7072,
      x: 622,
      y: 232,
      createdAtMs: now - 2 * hr,
      createdOrder: 97,
      reporter: 'Priya S.',
      confirmations: 4,
      status: 'reported',
      description: 'Yellow reflective strips have completely worn off; two-wheelers brake abruptly near morning school drop-off.',
      image: './src/assets/images/hazard_speedbreaker_1796640468440.jpg',
      afterImage: null,
      repairNotes: null,
      assignedCrew: null,
      resolvedAtMs: null,
    },
    {
      id: 'HZ-1045',
      title: 'Broken footpath slabs & parked scooters near Tech Park',
      category: 'footpath',
      severity: 'medium',
      severityScore: 6.8,
      location: 'ORR East Footpath, outside Prestige Tech Park Gate 2',
      ward: 'Bellandur (Ward 150)',
      lat: 12.9369,
      lng: 77.6998,
      x: 748,
      y: 448,
      createdAtMs: now - 3 * hr,
      createdOrder: 96,
      reporter: 'Rohan V.',
      confirmations: 5,
      status: 'verified',
      description: 'Collapsed storm-drain cover slabs and illegal scooter parking force pedestrians to walk directly in fast ORR traffic.',
      image: './src/assets/images/hazard_footpath_1796640468461.jpg',
      afterImage: null,
      repairNotes: null,
      assignedCrew: null,
      resolvedAtMs: null,
    },
    {
      id: 'HZ-1046',
      title: 'Unlit junction approach near Ecospace Ramp',
      category: 'streetlight',
      severity: 'critical',
      severityScore: 8.7,
      location: 'RMZ Ecospace Flyover South Exit, Bellandur',
      ward: 'Bellandur (Ward 150)',
      lat: 12.9278,
      lng: 77.6852,
      x: 520,
      y: 505,
      createdAtMs: now - 4 * hr,
      createdOrder: 95,
      reporter: 'Meera K.',
      confirmations: 4,
      status: 'reported',
      description: 'High-mast junction floodlight is tripping every 10 minutes, masking merging bus traffic at night.',
      image: './src/assets/images/hazard_dark_zone_1796640467347.jpg',
      afterImage: null,
      repairNotes: null,
      assignedCrew: null,
      resolvedAtMs: null,
    },
    {
      id: 'HZ-1047',
      title: 'Clustered potholes at Kundalahalli Signal turn',
      category: 'pothole',
      severity: 'medium',
      severityScore: 7.2,
      location: 'Varthur Main Rd, Kundalahalli Gate Junction',
      ward: 'Doddanekundi (Ward 85)',
      lat: 12.9571,
      lng: 77.7165,
      x: 785,
      y: 122,
      createdAtMs: now - 5 * hr,
      createdOrder: 94,
      reporter: 'Suresh B.',
      confirmations: 7,
      status: 'assigned',
      description: 'Three adjacent craters right at the left-turn filter lane slowing morning buses and creating swerve risks.',
      image: './src/assets/images/hazard_pothole_orr_1796640466722.jpg',
      afterImage: null,
      repairNotes: 'Cold-mix asphalt patching scheduled for night off-peak window.',
      assignedCrew: 'BBMP Road Patch Squad-07',
      resolvedAtMs: null,
    },
    {
      id: 'HZ-1048',
      title: 'Blind turn obstruction & faded lane markings',
      category: 'speedbreaker',
      severity: 'low',
      severityScore: 4.5,
      location: 'Green Glen Layout Main Rd, Bellandur',
      ward: 'Bellandur (Ward 150)',
      lat: 12.9242,
      lng: 77.6775,
      x: 410,
      y: 342,
      createdAtMs: now - 8 * hr,
      createdOrder: 93,
      reporter: 'Nikhil P.',
      confirmations: 3,
      status: 'reported',
      description: 'Overgrown avenue foliage obscures oncoming vehicles at the 90-degree bend near the community park.',
      image: './src/assets/images/hazard_speedbreaker_1796640468440.jpg',
      afterImage: null,
      repairNotes: null,
      assignedCrew: null,
      resolvedAtMs: null,
    },
    {
      id: 'HZ-1049',
      title: 'Stagnant rainwater pool near Iblur Loop',
      category: 'waterlogging',
      severity: 'medium',
      severityScore: 6.5,
      location: 'Sarjapur Rd Slip Lane, Iblur Junction',
      ward: 'HSR Sector 2 (Ward 174)',
      lat: 12.9194,
      lng: 77.6652,
      x: 338,
      y: 598,
      createdAtMs: now - 28 * hr,
      createdOrder: 92,
      reporter: 'Divya T.',
      confirmations: 9,
      status: 'resolved',
      description: 'Choked shoulder drain cleared by BBMP maintenance crew after 9 community verifications; lane is dry.',
      image: './src/assets/images/hazard_waterlogging_1796640467575.jpg',
      afterImage: './src/assets/images/hazard_footpath_1796640468461.jpg',
      repairNotes: 'Shoulder catchpit cleared, grate reseated, and carriageway washed.',
      assignedCrew: 'BBMP SWD Unit-02',
      resolvedAtMs: now - 6 * hr,
    },
    {
      id: 'HZ-1050',
      title: 'Exposed cable trench on Spice Garden footpath',
      category: 'footpath',
      severity: 'low',
      severityScore: 4.8,
      location: 'Spice Garden Rd, near Bus Stop',
      ward: 'Marathahalli (Ward 85)',
      lat: 12.9522,
      lng: 77.7095,
      x: 715,
      y: 222,
      createdAtMs: now - 36 * hr,
      createdOrder: 91,
      reporter: 'Arjun G.',
      confirmations: 6,
      status: 'resolved',
      description: 'Utility trench has been backfilled and concrete footpath slabs restored cleanly for pedestrians.',
      image: './src/assets/images/hazard_footpath_1796640468461.jpg',
      afterImage: './src/assets/images/hazard_speedbreaker_1796640468440.jpg',
      repairNotes: 'Trench compacted, interlocking paver slabs relaid and inspected.',
      assignedCrew: 'Mahadevapura Ward Squad-01',
      resolvedAtMs: now - 10 * hr,
    },
  ];

  const insertHazard = db.prepare(`
    INSERT INTO hazards (
      id, title, category, severity, severity_score, location, ward, lat, lng, x, y,
      created_at_ms, created_order, reporter, confirmations, status, description,
      before_image, after_image, repair_notes, assigned_crew, resolved_at_ms,
      ai_suggested, ai_confidence, ai_label, ai_confirmed_by_user, voice_language, voice_transcript
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, 0, NULL, NULL)
  `);

  const insertLog = db.prepare(`
    INSERT INTO repair_logs (hazard_id, status, notes, evidence_image, assigned_crew, actor, created_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (const s of seeds) {
      insertHazard.run(
        s.id,
        s.title,
        s.category,
        s.severity,
        s.severityScore,
        s.location,
        s.ward,
        s.lat,
        s.lng,
        s.x,
        s.y,
        s.createdAtMs,
        s.createdOrder,
        s.reporter,
        s.confirmations,
        s.status,
        s.description,
        s.image,
        s.afterImage,
        s.repairNotes,
        s.assignedCrew,
        s.resolvedAtMs
      );
      if (s.status !== 'reported') {
        insertLog.run(
          s.id,
          s.status,
          s.repairNotes || `Status initialized at ${s.status}`,
          s.afterImage,
          s.assignedCrew,
          'Municipal Dispatch',
          s.resolvedAtMs || s.createdAtMs + 20 * min
        );
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

seedInitialHazardsIfEmpty();

function mapHazardRow(row: Record<string, unknown>, upvotedSet: Set<string>): HazardRecord {
  const createdAtMs = Number(row.created_at_ms);
  return {
    id: String(row.id),
    title: String(row.title),
    category: String(row.category) as HazardCategory,
    severity: String(row.severity) as HazardSeverity,
    severityScore: Number(row.severity_score),
    location: String(row.location),
    ward: String(row.ward),
    lat: Number(row.lat),
    lng: Number(row.lng),
    x: Number(row.x),
    y: Number(row.y),
    createdAtMs,
    timestamp: formatRelativeTime(createdAtMs),
    createdOrder: Number(row.created_order),
    reporter: String(row.reporter),
    confirmations: Number(row.confirmations),
    upvotedByUser: upvotedSet.has(String(row.id)),
    status: normalizeStatus(String(row.status)),
    description: String(row.description),
    image: String(row.before_image),
    afterImage: row.after_image ? String(row.after_image) : null,
    repairNotes: row.repair_notes ? String(row.repair_notes) : null,
    assignedCrew: row.assigned_crew ? String(row.assigned_crew) : null,
    resolvedAtMs: row.resolved_at_ms ? Number(row.resolved_at_ms) : null,
    aiSuggested: Number(row.ai_suggested) === 1,
    aiConfidence: row.ai_confidence !== null && row.ai_confidence !== undefined ? Number(row.ai_confidence) : null,
    aiLabel: row.ai_label ? String(row.ai_label) : null,
    aiConfirmedByUser: Number(row.ai_confirmed_by_user) === 1,
    voiceLanguage: row.voice_language ? String(row.voice_language) : null,
    voiceTranscript: row.voice_transcript ? String(row.voice_transcript) : null,
  };
}

export function listHazards(clientId = ''): HazardRecord[] {
  const rows = db
    .prepare('SELECT * FROM hazards ORDER BY created_order DESC, created_at_ms DESC')
    .all() as Array<Record<string, unknown>>;

  const upvotedSet = new Set<string>();
  if (clientId) {
    const votes = db
      .prepare('SELECT hazard_id FROM hazard_confirmations WHERE client_id = ?')
      .all(clientId) as Array<{ hazard_id: string }>;
    for (const v of votes) upvotedSet.add(v.hazard_id);
  }

  return rows.map((r) => mapHazardRow(r, upvotedSet));
}

export function getHazardRepairLogs(hazardId: string): RepairLogRecord[] {
  const rows = db
    .prepare('SELECT * FROM repair_logs WHERE hazard_id = ? ORDER BY created_at_ms DESC')
    .all(hazardId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: Number(r.id),
    hazardId: String(r.hazard_id),
    status: normalizeStatus(String(r.status)),
    notes: String(r.notes),
    evidenceImage: r.evidence_image ? String(r.evidence_image) : null,
    assignedCrew: r.assigned_crew ? String(r.assigned_crew) : null,
    actor: String(r.actor),
    createdAtMs: Number(r.created_at_ms),
  }));
}

export function createHazardRecord(input: {
  title: string;
  category: HazardCategory;
  severity: HazardSeverity;
  location: string;
  ward: string;
  lat: number;
  lng: number;
  x: number;
  y: number;
  description: string;
  image?: string;
  reporter?: string;
  aiSuggested?: boolean;
  aiConfidence?: number | null;
  aiLabel?: string | null;
  aiConfirmedByUser?: boolean;
  voiceLanguage?: string | null;
  voiceTranscript?: string | null;
  clientId?: string;
}): HazardRecord {
  const maxOrderRow = db
    .prepare('SELECT COALESCE(MAX(created_order), 100) as maxOrder, COUNT(*) as cnt FROM hazards')
    .get() as { maxOrder: number; cnt: number };

  const nextNum = 1041 + Number(maxOrderRow.cnt);
  let candidateId = `HZ-${nextNum}`;
  while (db.prepare('SELECT 1 FROM hazards WHERE id = ?').get(candidateId)) {
    candidateId = `HZ-${nextNum + Math.floor(Math.random() * 900 + 100)}`;
  }

  const now = Date.now();
  const sevScore =
    input.severity === 'critical' ? 9.0 : input.severity === 'medium' ? 6.8 : 4.2;
  const roundedLat = Math.round(Number(input.lat) * 10000) / 10000;
  const roundedLng = Math.round(Number(input.lng) * 10000) / 10000;
  const safeImage = sanitizeImageValue(input.image, input.category);

  db.exec('BEGIN');
  try {
    db.prepare(`
      INSERT INTO hazards (
        id, title, category, severity, severity_score, location, ward, lat, lng, x, y,
        created_at_ms, created_order, reporter, confirmations, status, description,
        before_image, ai_suggested, ai_confidence, ai_label, ai_confirmed_by_user,
        voice_language, voice_transcript
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'reported', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      candidateId,
      input.title,
      input.category,
      input.severity,
      sevScore,
      input.location,
      input.ward,
      roundedLat,
      roundedLng,
      Math.round(input.x),
      Math.round(input.y),
      now,
      Number(maxOrderRow.maxOrder) + 1,
      input.reporter || 'Citizen Reporter',
      input.description,
      safeImage,
      input.aiSuggested ? 1 : 0,
      input.aiConfidence ?? null,
      input.aiLabel ?? null,
      input.aiConfirmedByUser ? 1 : 0,
      input.voiceLanguage ?? null,
      input.voiceTranscript ?? null
    );

    if (input.clientId) {
      db.prepare(`
        INSERT OR IGNORE INTO hazard_confirmations (hazard_id, client_id, created_at_ms)
        VALUES (?, ?, ?)
      `).run(candidateId, input.clientId, now);
    }

    db.prepare(`
      INSERT INTO repair_logs (hazard_id, status, notes, evidence_image, assigned_crew, actor, created_at_ms)
      VALUES (?, 'reported', ?, ?, NULL, ?, ?)
    `).run(
      candidateId,
      input.aiSuggested
        ? 'Citizen report submitted after reviewing Gemini Vision suggestion.'
        : 'Citizen hazard report submitted.',
      null,
      input.reporter || 'Citizen Reporter',
      now
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const created = listHazards(input.clientId || '').find((h) => h.id === candidateId);
  if (!created) throw new Error('Failed to load created hazard');
  return created;
}

export function toggleHazardConfirmation(hazardId: string, clientId: string): {
  hazard: HazardRecord;
  upvoted: boolean;
  upgradedToVerified: boolean;
} | null {
  const row = db.prepare('SELECT * FROM hazards WHERE id = ?').get(hazardId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const existingVote = db
    .prepare('SELECT 1 FROM hazard_confirmations WHERE hazard_id = ? AND client_id = ?')
    .get(hazardId, clientId);

  const now = Date.now();
  let confirmations = Number(row.confirmations);
  let status = normalizeStatus(String(row.status));
  let upvoted = false;
  let upgradedToVerified = false;

  db.exec('BEGIN');
  try {
    if (existingVote) {
      db.prepare('DELETE FROM hazard_confirmations WHERE hazard_id = ? AND client_id = ?').run(hazardId, clientId);
      confirmations = Math.max(1, confirmations - 1);
      upvoted = false;
    } else {
      db.prepare('INSERT INTO hazard_confirmations (hazard_id, client_id, created_at_ms) VALUES (?, ?, ?)').run(
        hazardId,
        clientId,
        now
      );
      confirmations += 1;
      upvoted = true;
      if (status === 'reported' && confirmations >= VERIFICATION_THRESHOLD) {
        status = 'verified';
        upgradedToVerified = true;
        db.prepare(`
          INSERT INTO repair_logs (hazard_id, status, notes, evidence_image, assigned_crew, actor, created_at_ms)
          VALUES (?, 'verified', ?, NULL, NULL, 'Community Consensus', ?)
        `).run(hazardId, `Reached ${VERIFICATION_THRESHOLD} community confirmations.`, now);
      }
    }

    db.prepare('UPDATE hazards SET confirmations = ?, status = ? WHERE id = ?').run(confirmations, status, hazardId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const hazard = listHazards(clientId).find((h) => h.id === hazardId)!;
  return { hazard, upvoted, upgradedToVerified };
}

export function updateHazardRepair(input: {
  hazardId: string;
  status: HazardStatus;
  notes?: string;
  afterImage?: string | null;
  assignedCrew?: string | null;
  actor: string;
  clientId?: string;
}): HazardRecord | null {
  const row = db.prepare('SELECT * FROM hazards WHERE id = ?').get(input.hazardId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const now = Date.now();
  const nextStatus = normalizeStatus(input.status);
  const safeAfterImage =
    input.afterImage !== undefined
      ? sanitizeOptionalImageValue(input.afterImage)
      : row.after_image
      ? String(row.after_image)
      : null;

  const nextNotes =
    input.notes !== undefined && input.notes.trim()
      ? input.notes.trim()
      : row.repair_notes
      ? String(row.repair_notes)
      : null;

  const nextCrew =
    input.assignedCrew !== undefined && input.assignedCrew !== null && input.assignedCrew.trim()
      ? input.assignedCrew.trim()
      : row.assigned_crew
      ? String(row.assigned_crew)
      : null;

  const resolvedAtMs =
    nextStatus === 'resolved'
      ? Number(row.resolved_at_ms || now)
      : null;

  db.exec('BEGIN');
  try {
    db.prepare(`
      UPDATE hazards
      SET status = ?,
          after_image = ?,
          repair_notes = ?,
          assigned_crew = ?,
          resolved_at_ms = ?
      WHERE id = ?
    `).run(nextStatus, safeAfterImage, nextNotes, nextCrew, resolvedAtMs, input.hazardId);

    db.prepare(`
      INSERT INTO repair_logs (hazard_id, status, notes, evidence_image, assigned_crew, actor, created_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.hazardId,
      nextStatus,
      nextNotes || `Status updated to ${nextStatus}`,
      safeAfterImage,
      nextCrew,
      input.actor,
      now
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return listHazards(input.clientId || '').find((h) => h.id === input.hazardId) || null;
}

export interface RiskZoneAssessment {
  id: string;
  name: string;
  ward: string;
  x: number;
  y: number;
  lat: number;
  lng: number;
  riskScore: number;
  riskLevel: 'low' | 'moderate' | 'high' | 'critical';
  color: string;
  activeCount: number;
  verifiedCount: number;
  unverifiedCount: number;
  freshnessFactor: number;
  freshnessLabel: string;
  topHazardTitle: string;
  factors: string;
}

export function computePredictiveRiskZones(hazards?: HazardRecord[]): RiskZoneAssessment[] {
  const list = hazards || listHazards();
  const now = Date.now();

  return CORRIDOR_ZONES.map((zone) => {
    const nearby = list.filter((h) => Math.hypot(h.x - zone.x, h.y - zone.y) <= 135);
    const active = nearby.filter((h) => h.status !== 'resolved');

    if (active.length === 0) {
      const resolvedNearby = nearby.filter((h) => h.status === 'resolved').length;
      const baseScore = resolvedNearby > 0 ? 18 : 12;
      return {
        ...zone,
        riskScore: baseScore,
        riskLevel: 'low' as const,
        color: '#10B981',
        activeCount: 0,
        verifiedCount: 0,
        unverifiedCount: 0,
        freshnessFactor: 0.4,
        freshnessLabel: 'No recent active incidents',
        topHazardTitle: resolvedNearby > 0 ? 'Recent issues cleared' : 'Normal corridor flow',
        factors: `0 active hazards · ${resolvedNearby} resolved historically`,
      };
    }

    let severityPoints = 0;
    let verificationBonus = 0;
    let totalConfirmations = 0;
    let freshnessSum = 0;
    let verifiedCount = 0;
    let unverifiedCount = 0;
    let topHazard = active[0];

    for (const h of active) {
      if (h.severityScore > topHazard.severityScore) topHazard = h;
      const isVerified = h.status !== 'reported';
      if (isVerified) verifiedCount += 1;
      else unverifiedCount += 1;

      const ageHours = Math.max(0, (now - h.createdAtMs) / 3_600_000);
      const freshness =
        ageHours <= 1 ? 1.0 : ageHours <= 6 ? 0.88 : ageHours <= 24 ? 0.72 : 0.52;
      freshnessSum += freshness;

      const sevBase = h.severity === 'critical' ? 30 : h.severity === 'medium' ? 18 : 9;
      const verMult = isVerified ? 1.25 : 0.82;
      severityPoints += sevBase * (h.severityScore / 10) * verMult * freshness;
      verificationBonus += isVerified ? 8 : 2;
      totalConfirmations += h.confirmations;
    }

    const avgFreshness = Number((freshnessSum / active.length).toFixed(2));
    const frequencyPoints = Math.min(26, active.length * 7 + totalConfirmations * 0.75);
    const rawScore = Math.round(Math.min(100, Math.max(10, severityPoints + verificationBonus + frequencyPoints)));

    const riskLevel: 'low' | 'moderate' | 'high' | 'critical' =
      rawScore >= 80 ? 'critical' : rawScore >= 60 ? 'high' : rawScore >= 35 ? 'moderate' : 'low';
    const color =
      riskLevel === 'critical'
        ? '#DC2626'
        : riskLevel === 'high'
        ? '#EA580C'
        : riskLevel === 'moderate'
        ? '#F59E0B'
        : '#10B981';

    const freshnessLabel =
      avgFreshness >= 0.9 ? 'Very Fresh (< 2h)' : avgFreshness >= 0.75 ? 'Recent (< 6h)' : 'Active (> 6h)';

    return {
      ...zone,
      riskScore: rawScore,
      riskLevel,
      color,
      activeCount: active.length,
      verifiedCount,
      unverifiedCount,
      freshnessFactor: avgFreshness,
      freshnessLabel,
      topHazardTitle: topHazard.title,
      factors: `${active.length} active (${verifiedCount} verified) · ${totalConfirmations} upvotes · ${freshnessLabel}`,
    };
  }).sort((a, b) => b.riskScore - a.riskScore);
}

function pointToPolylineDistance(px: number, py: number, pts: Array<{ x: number; y: number }>): number {
  let minDist = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i].x;
    const ay = pts[i].y;
    const bx = pts[i + 1].x;
    const by = pts[i + 1].y;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    const projX = ax + t * dx;
    const projY = ay + t * dy;
    const d = Math.hypot(px - projX, py - projY);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

export function compareCorridorRoutes(fromKey: string, toKey: string, hazardsInput?: HazardRecord[]) {
  const hazards = hazardsInput || listHazards();
  const fromNode = ROUTE_NODES[fromKey] || ROUTE_NODES.marathahalli;
  const toNode = ROUTE_NODES[toKey] || ROUTE_NODES.iblu;

  if (fromNode.key === toNode.key) {
    const pt = `${fromNode.x},${fromNode.y} ${fromNode.x + 24},${fromNode.y + 8}`;
    const ll = [
      { lat: fromNode.lat, lng: fromNode.lng },
      { lat: fromNode.lat + 0.001, lng: fromNode.lng + 0.001 },
    ];
    return {
      fromNode,
      toNode,
      fastest: {
        points: pt,
        latLngPath: ll,
        mins: 2,
        km: '0.3 km',
        verifiedHazards: 0,
        unverifiedHazards: 0,
        hazardNames: [],
        dataSufficiency: 'sufficient' as const,
        safetyScore: null,
        via: fromNode.name,
        summary: 'Origin and destination are the same stop.',
        explanation: 'Select a different destination to compare corridor hazard profiles.',
      },
      safe: {
        points: pt,
        latLngPath: ll,
        mins: 2,
        delta: 0,
        km: '0.3 km',
        verifiedHazards: 0,
        unverifiedHazards: 0,
        hazardNames: [],
        dataSufficiency: 'insufficient' as const,
        safetyScore: null,
        via: fromNode.name,
        summary: 'Same location selected — choose another stop to evaluate routes.',
        explanation: 'Route safety evaluation requires distinct origin and destination points.',
      },
      protected: {
        points: pt,
        latLngPath: ll,
        mins: 4,
        delta: 2,
        km: '0.3 km',
        verifiedHazards: 0,
        unverifiedHazards: 0,
        hazardNames: [],
        dataSufficiency: 'insufficient' as const,
        safetyScore: null,
        via: fromNode.name,
        summary: 'Same location selected — choose another stop to evaluate routes.',
        explanation: 'Select another stop to compare pedestrian and cycle corridors.',
      },
    };
  }

  const distPx = Math.hypot(toNode.x - fromNode.x, toNode.y - fromNode.y);
  const baseKm = Math.max(1.2, Number((distPx / 95).toFixed(1)));
  const fastestMins = Math.max(7, Math.round(distPx / 36));
  const goingNorth = fromNode.y > toNode.y;

  const fastPoly = [
    { x: fromNode.x, y: fromNode.y },
    { x: 520, y: fromNode.y },
    { x: 520, y: toNode.y },
    { x: toNode.x, y: toNode.y },
  ];
  const fastLatLng = [
    { lat: fromNode.lat, lng: fromNode.lng },
    { lat: 12.9412, lng: 77.6989 },
    { lat: toNode.lat, lng: toNode.lng },
  ];

  const safeMidRaw = [
    { x: 650, y: 225 },
    { x: 860, y: 225 },
    { x: 860, y: 420 },
    { x: 590, y: 420 },
    { x: 590, y: 590 },
  ];
  const safeMidLl = [
    { lat: 12.9488, lng: 77.7072 },
    { lat: 12.9395, lng: 77.7025 },
    { lat: 12.9278, lng: 77.6852 },
  ];
  if (goingNorth) {
    safeMidRaw.reverse();
    safeMidLl.reverse();
  }
  const safePoly = [
    { x: fromNode.x, y: fromNode.y },
    { x: goingNorth ? 590 : 650, y: fromNode.y },
    ...safeMidRaw,
    { x: toNode.x, y: toNode.y },
  ];
  const safeLatLng = [{ lat: fromNode.lat, lng: fromNode.lng }, ...safeMidLl, { lat: toNode.lat, lng: toNode.lng }];

  const protMidRaw = [
    { x: 410, y: 335 },
    { x: 595, y: 335 },
    { x: 595, y: 555 },
    { x: 485, y: 595 },
  ];
  const protMidLl = [
    { lat: 12.9445, lng: 77.6845 },
    { lat: 12.9335, lng: 77.6915 },
  ];
  if (goingNorth) {
    protMidRaw.reverse();
    protMidLl.reverse();
  }
  const protPoly = [
    { x: fromNode.x, y: fromNode.y },
    { x: goingNorth ? 485 : 410, y: fromNode.y },
    ...protMidRaw,
    { x: toNode.x, y: toNode.y },
  ];
  const protLatLng = [{ lat: fromNode.lat, lng: fromNode.lng }, ...protMidLl, { lat: toNode.lat, lng: toNode.lng }];

  const evaluatePolyline = (poly: Array<{ x: number; y: number }>, radiusPx = 56) => {
    const near = hazards.filter((h) => pointToPolylineDistance(h.x, h.y, poly) <= radiusPx);
    const verifiedActive = near.filter(
      (h) => h.status === 'verified' || h.status === 'assigned' || h.status === 'in_progress'
    );
    const unverifiedActive = near.filter((h) => h.status === 'reported');
    const resolvedObservations = near.filter((h) => h.status === 'resolved');
    const verifiedObservationsCount = verifiedActive.length + resolvedObservations.length;
    const dataSufficiency: 'sufficient' | 'insufficient' =
      verifiedObservationsCount >= 2 || (near.length >= 2 && verifiedActive.length >= 1)
        ? 'sufficient'
        : 'insufficient';

    const penalty = verifiedActive.reduce(
      (sum, h) => sum + (h.severity === 'critical' ? 24 : h.severity === 'medium' ? 14 : 7),
      0
    );
    const safetyScore =
      dataSufficiency === 'sufficient' ? Math.max(25, Math.min(97, 96 - penalty)) : null;

    return {
      verifiedHazards: verifiedActive.length,
      unverifiedHazards: unverifiedActive.length,
      resolvedCount: resolvedObservations.length,
      hazardNames: verifiedActive.slice(0, 3).map((h) => h.title),
      dataSufficiency,
      safetyScore,
    };
  };

  const fastEval = evaluatePolyline(fastPoly, 62);
  const safeEval = evaluatePolyline(safePoly, 48);
  const protEval = evaluatePolyline(protPoly, 48);

  const safeSummary =
    safeEval.dataSufficiency === 'sufficient'
      ? safeEval.verifiedHazards <= fastEval.verifiedHazards
        ? `Avoids ${Math.max(0, fastEval.verifiedHazards - safeEval.verifiedHazards)} verified hazard(s) on ORR (${safeEval.verifiedHazards} verified, ${safeEval.unverifiedHazards} unverified)`
        : `${safeEval.verifiedHazards} verified hazard(s) · ${safeEval.unverifiedHazards} unverified report(s)`
      : `Insufficient verified hazard data (${safeEval.verifiedHazards + safeEval.resolvedCount} verified points) — caution advised`;

  const safeExplanation =
    safeEval.dataSufficiency === 'sufficient'
      ? fastEval.verifiedHazards > safeEval.verifiedHazards
        ? `Recommended because it routes around ${fastEval.verifiedHazards} verified ORR hazard(s) (${fastEval.hazardNames[0] || 'road damage'}) for +2 mins.`
        : `Evaluated with ${safeEval.verifiedHazards + safeEval.resolvedCount} verified corridor reports; ${safeEval.verifiedHazards} active verified hazard(s) present.`
      : 'Safety score withheld: fewer than 2 verified community observations along this bypass. Exercise caution.';

  const protSummary =
    protEval.dataSufficiency === 'sufficient'
      ? `${protEval.verifiedHazards} verified · ${protEval.unverifiedHazards} unverified · Calm street loop`
      : `Insufficient verified coverage along Green Glen loop (${protEval.unverifiedHazards} unverified)`;

  const protExplanation =
    protEval.dataSufficiency === 'sufficient'
      ? `Lower-speed residential loop with ${protEval.verifiedHazards} verified active hazard(s) and ${protEval.resolvedCount} resolved check(s).`
      : 'Insufficient verified footpath/lighting checks on this segment to assert safety.';

  return {
    fromNode,
    toNode,
    fastest: {
      points: fastPoly.map((p) => `${p.x},${p.y}`).join(' '),
      latLngPath: fastLatLng,
      mins: fastestMins,
      km: `${baseKm} km`,
      via: 'ORR Main Spine & Service Rd',
      ...fastEval,
      summary: `${fastEval.verifiedHazards} verified · ${fastEval.unverifiedHazards} unverified active hazard(s)`,
      explanation:
        fastEval.verifiedHazards > 0
          ? `Direct ORR route passes ${fastEval.verifiedHazards} verified hazard(s): ${fastEval.hazardNames.join('; ')}.`
          : 'Direct ORR corridor with low verified hazard count right now.',
    },
    safe: {
      points: safePoly.map((p) => `${p.x},${p.y}`).join(' '),
      latLngPath: safeLatLng,
      mins: fastestMins + 2,
      delta: 2,
      km: `${(baseKm + 0.6).toFixed(1)} km`,
      via: 'Munnekollal Cross · Cessna Lit Loop',
      ...safeEval,
      summary: safeSummary,
      explanation: safeExplanation,
    },
    protected: {
      points: protPoly.map((p) => `${p.x},${p.y}`).join(' '),
      latLngPath: protLatLng,
      mins: fastestMins + 4,
      delta: 4,
      km: `${(baseKm + 0.9).toFixed(1)} km`,
      via: 'Green Glen Ave · School Safety Zone',
      ...protEval,
      summary: protSummary,
      explanation: protExplanation,
    },
  };
}

export function getLiveAnalytics(hazardsInput?: HazardRecord[]) {
  const hazards = hazardsInput || listHazards();
  const total = hazards.length;
  const pendingCount = hazards.filter((h) => h.status === 'reported').length;
  const verifiedOnlyCount = hazards.filter((h) => h.status === 'verified').length;
  const assignedCount = hazards.filter((h) => h.status === 'assigned').length;
  const inProgressCount = hazards.filter((h) => h.status === 'in_progress').length;
  const resolvedCount = hazards.filter((h) => h.status === 'resolved').length;
  const verifiedTotal = hazards.filter((h) => h.status !== 'reported').length;
  const verifiedPct = total ? Math.round((verifiedTotal / total) * 100) : 0;
  const criticalActive = hazards.filter((h) => h.severity === 'critical' && h.status !== 'resolved').length;
  const aiAssistedCount = hazards.filter((h) => h.aiSuggested).length;
  const evidenceBackedRepairs = hazards.filter((h) => h.status === 'resolved' && Boolean(h.afterImage)).length;

  const resolvedWithDuration = hazards.filter((h) => h.status === 'resolved' && h.resolvedAtMs);
  const avgResolutionHours = resolvedWithDuration.length
    ? Math.max(
        1,
        Math.round(
          resolvedWithDuration.reduce((sum, h) => sum + ((h.resolvedAtMs! - h.createdAtMs) / 3_600_000), 0) /
            resolvedWithDuration.length
        )
      )
    : 0;

  const totalConfirmations = hazards.reduce((sum, h) => sum + h.confirmations, 0);
  const distinctReporters = new Set(hazards.map((h) => h.reporter)).size;

  const wardNames = ['Marathahalli (Ward 85)', 'Bellandur (Ward 150)', 'Doddanekundi (Ward 85)', 'HSR Sector 2 (Ward 174)'];
  const wardScores = wardNames.map((wardName) => {
    const wardHazards = hazards.filter((h) => h.ward === wardName);
    const active = wardHazards.filter((h) => h.status !== 'resolved');
    const penalty = active.reduce((sum, h) => {
      const w = h.severity === 'critical' ? 14 : h.severity === 'medium' ? 8 : 4;
      const ver = h.status === 'reported' ? 0.7 : 1.0;
      return sum + w * ver;
    }, 0);
    const resolvedBonus = wardHazards.filter((h) => h.status === 'resolved').length * 3;
    const score = Math.max(20, Math.min(98, Math.round(95 - penalty + resolvedBonus)));
    const status =
      score < 65 ? 'High Risk Corridor' : score < 80 ? 'Active Maintenance' : 'Good Safety Index';
    return {
      name: wardName,
      query: wardName.split(' ')[0],
      score,
      activeCount: active.length,
      resolvedCount: wardHazards.length - active.length,
      status,
    };
  });

  const riskZones = computePredictiveRiskZones(hazards);
  const highRiskZones = riskZones.filter((z) => z.riskScore >= 60);

  return {
    total,
    pendingCount,
    verifiedOnlyCount,
    assignedCount,
    inProgressCount,
    resolvedCount,
    verifiedTotal,
    verifiedPct,
    criticalActive,
    aiAssistedCount,
    evidenceBackedRepairs,
    avgResolutionHours,
    totalConfirmations,
    distinctReporters,
    wardScores,
    riskZones,
    highRiskZoneCount: highRiskZones.length,
  };
}
