import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { HazardCategory, HazardSeverity } from './db.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error('GEMINI_API_KEY is not configured in server environment secrets.');
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface VisionHazardResult {
  detectedHazard: boolean;
  category: HazardCategory;
  severity: HazardSeverity;
  confidence: number;
  title: string;
  description: string;
  detectedIssues: string[];
}

export interface VoiceHazardResult {
  transcript: string;
  detectedLanguage: 'English' | 'Kannada' | 'Mixed';
  title: string;
  category: HazardCategory;
  severity: HazardSeverity;
  location: string;
  description: string;
  confidence: number;
}

export async function detectHazardFromImage(
  imageBase64: string,
  mimeType: string
): Promise<VisionHazardResult> {
  const ai = getAiClient();
  const cleanMime = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mimeType.toLowerCase())
    ? mimeType.toLowerCase() === 'image/jpg'
      ? 'image/jpeg'
      : mimeType.toLowerCase()
    : 'image/jpeg';

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: cleanMime,
            data: imageBase64,
          },
        },
        {
          text:
            'Inspect this street or road photograph for urban road safety hazards. ' +
            'Identify potholes, asphalt cracks, damaged road surfaces, waterlogging/open drains, ' +
            'broken or missing streetlights (dark zones), unmarked speed breakers/blind turns, or encroached footpaths. ' +
            'Classify into the single best matching SafeRoute category ("pothole", "streetlight", "waterlogging", "speedbreaker", "footpath") ' +
            'and severity ("low", "medium", "critical"). Keep title concise and description factual based strictly on what is visible.',
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detectedHazard: {
            type: Type.BOOLEAN,
            description: 'True if a road or pedestrian safety hazard is visible in the photo.',
          },
          category: {
            type: Type.STRING,
            description: 'One of: pothole, streetlight, waterlogging, speedbreaker, footpath',
          },
          severity: {
            type: Type.STRING,
            description: 'One of: low, medium, critical',
          },
          confidence: {
            type: Type.NUMBER,
            description: 'Confidence score from 0 to 100.',
          },
          title: {
            type: Type.STRING,
            description: 'Short factual hazard headline under 70 characters.',
          },
          description: {
            type: Type.STRING,
            description: '1-2 concise sentences describing visible road damage or risk.',
          },
          detectedIssues: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Up to 4 short tags of visible issues (e.g. pothole, cracks, waterlogging, broken streetlight).',
          },
        },
        required: ['detectedHazard', 'category', 'severity', 'confidence', 'title', 'description', 'detectedIssues'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<VisionHazardResult>;
  const validCats: HazardCategory[] = ['pothole', 'streetlight', 'waterlogging', 'speedbreaker', 'footpath'];
  const validSev: HazardSeverity[] = ['low', 'medium', 'critical'];

  return {
    detectedHazard: Boolean(parsed.detectedHazard ?? true),
    category: validCats.includes(parsed.category as HazardCategory)
      ? (parsed.category as HazardCategory)
      : 'pothole',
    severity: validSev.includes(parsed.severity as HazardSeverity)
      ? (parsed.severity as HazardSeverity)
      : 'medium',
    confidence: Math.max(0, Math.min(100, Math.round(Number(parsed.confidence ?? 82)))),
    title: String(parsed.title || 'Road surface hazard detected in photo').slice(0, 100),
    description: String(parsed.description || 'Road defect detected from uploaded photograph. Please review before submitting.').slice(0, 320),
    detectedIssues: Array.isArray(parsed.detectedIssues)
      ? parsed.detectedIssues.slice(0, 4).map((x) => String(x))
      : [],
  };
}

export async function processVoiceReport(input: {
  audioBase64?: string;
  audioMimeType?: string;
  spokenText?: string;
  preferredLanguage?: 'kn-IN' | 'en-IN';
}): Promise<VoiceHazardResult> {
  const ai = getAiClient();
  let transcript = (input.spokenText || '').trim();

  if (input.audioBase64 && input.audioMimeType) {
    const allowedAudio = ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg'];
    const cleanMime = input.audioMimeType.split(';')[0].trim().toLowerCase();
    const mimeType = allowedAudio.includes(cleanMime) ? cleanMime : 'audio/webm';

    const langHint =
      input.preferredLanguage === 'kn-IN'
        ? 'Transcribe this Kannada (or Kannada/English code-mixed) road hazard voice report accurately in its spoken language.'
        : 'Transcribe this English (or Kannada/English code-mixed) road hazard voice report accurately.';

    const transcribeResp = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: input.audioBase64,
            },
          },
          { text: langHint },
        ],
      },
    });
    transcript = (transcribeResp.text ?? '').trim();
  }

  if (!transcript) {
    const err = new Error('No speech audio or transcript detected. Please speak clearly and try again.');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const structuredResp = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents:
      `Convert this Bengaluru citizen road-safety voice report (which may be in Kannada, English, or Kanglish) into a structured hazard report in English.\n` +
      `Preferred input language hint: ${input.preferredLanguage || 'en-IN'}\n` +
      `Transcript: "${transcript}"`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detectedLanguage: {
            type: Type.STRING,
            description: 'One of: English, Kannada, Mixed',
          },
          title: {
            type: Type.STRING,
            description: 'Clear English hazard title under 75 characters.',
          },
          category: {
            type: Type.STRING,
            description: 'One of: pothole, streetlight, waterlogging, speedbreaker, footpath',
          },
          severity: {
            type: Type.STRING,
            description: 'One of: low, medium, critical',
          },
          location: {
            type: Type.STRING,
            description: 'Extracted street, junction, or landmark name in English (empty string if not mentioned).',
          },
          description: {
            type: Type.STRING,
            description: 'Clear 1-2 sentence English safety description summarizing the spoken report.',
          },
          confidence: {
            type: Type.NUMBER,
            description: 'Confidence score 0-100.',
          },
        },
        required: ['detectedLanguage', 'title', 'category', 'severity', 'location', 'description', 'confidence'],
      },
    },
  });

  const parsed = JSON.parse((structuredResp.text ?? '{}').trim()) as Partial<VoiceHazardResult>;
  const validCats: HazardCategory[] = ['pothole', 'streetlight', 'waterlogging', 'speedbreaker', 'footpath'];
  const validSev: HazardSeverity[] = ['low', 'medium', 'critical'];

  return {
    transcript,
    detectedLanguage:
      parsed.detectedLanguage === 'Kannada' || parsed.detectedLanguage === 'Mixed'
        ? parsed.detectedLanguage
        : 'English',
    title: String(parsed.title || 'Voice-reported road hazard').slice(0, 100),
    category: validCats.includes(parsed.category as HazardCategory)
      ? (parsed.category as HazardCategory)
      : 'pothole',
    severity: validSev.includes(parsed.severity as HazardSeverity)
      ? (parsed.severity as HazardSeverity)
      : 'medium',
    location: String(parsed.location || '').slice(0, 140),
    description: String(parsed.description || transcript).slice(0, 320),
    confidence: Math.max(0, Math.min(100, Math.round(Number(parsed.confidence ?? 85)))),
  };
}
