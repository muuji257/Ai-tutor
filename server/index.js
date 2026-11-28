
import "dotenv/config";
import express from "express";
import cors from "cors";
import OpenAI from "openai";

const app = express();

app.use(cors({
  origin: process.env.CLIENT_ORIGIN || true
}));

app.use(express.json({ limit: "3mb" }));

// =====================================
// PROVIDER CONFIGURATION
// =====================================

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const GROQ_API_KEY = process.env.GROQ_API_KEY;

const GROQ_ENABLED = process.env.ENABLE_GROQ === "true";
const GROQ_MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-20b";

const speechClient = process.env.OPENAI_API_KEY
  ? new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      timeout: 30000,
      maxRetries: 0
    })
  : null;

const openRouterClient = OPENROUTER_API_KEY
  ? new OpenAI({
      apiKey: OPENROUTER_API_KEY,
      baseURL: "https://openrouter.ai/api/v1",
      timeout: 25000,
      maxRetries: 0
    })
  : null;

const groqClient = GROQ_API_KEY && GROQ_ENABLED
  ? new OpenAI({
      apiKey: GROQ_API_KEY,
      baseURL: "https://api.groq.com/openai/v1",
      timeout: 25000,
      maxRetries: 0
    })
  : null;


// =====================================
// JSON PARSER
// =====================================

function parseAIJson(raw) {
  if (!raw || typeof raw !== "string") {
    throw new Error("AI returned an empty response.");
  }

  let cleaned = raw.trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");

    if (first !== -1 && last > first) {
      return JSON.parse(cleaned.slice(first, last + 1));
    }

    throw new Error("AI returned invalid JSON.");
  }
}


// =====================================
// GEMINI
// =====================================

async function askGemini(prompt, maxOutputTokens) {
  if (!GEMINI_API_KEY) {
    throw new Error("Gemini API key missing.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY
        },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [{ text: prompt }]
          }],
          generationConfig: {
            responseMimeType: "application/json",
            maxOutputTokens,
            temperature: 0.5
          }
        })
      }
    );

    const body = await response.text();
    let data;

    try {
      data = JSON.parse(body);
    } catch {
      throw new Error("Gemini returned an invalid response.");
    }

    if (!response.ok) {
      throw new Error(
        data.error?.message || `Gemini failed (${response.status}).`
      );
    }

    const raw = data.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("");

    return parseAIJson(raw);
  } finally {
    clearTimeout(timeout);
  }
}


// =====================================
// OPENAI-COMPATIBLE PROVIDERS
// =====================================

async function askCompatibleProvider(client, model, prompt, maxOutputTokens) {
  const completion = await client.chat.completions.create({
    model,
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    max_tokens: maxOutputTokens,
    temperature: 0.5
  });

  return parseAIJson(
    completion.choices?.[0]?.message?.content
  );
}


// =====================================
// AI FALLBACK ROUTER
// =====================================

async function askAI(prompt, maxOutputTokens = 4096) {
  const providers = [];

  if (GEMINI_API_KEY) {
    providers.push({
      name: "Gemini",
      run: () => askGemini(prompt, maxOutputTokens)
    });
  }

  if (openRouterClient) {
    providers.push({
      name: "OpenRouter",
      run: () => askCompatibleProvider(
        openRouterClient,
        "openrouter/free",
        prompt,
        maxOutputTokens
      )
    });
  }

  if (groqClient) {
    providers.push({
      name: "Groq",
      run: () => askCompatibleProvider(
        groqClient,
        GROQ_MODEL,
        prompt,
        maxOutputTokens
      )
    });
  }

  if (!providers.length) {
    throw new Error("No AI provider is configured.");
  }

  const errors = [];

  for (const provider of providers) {
    try {
      console.log(`Trying ${provider.name}...`);

      const result = await provider.run();

      console.log(`${provider.name} responded successfully.`);

      return {
        result,
        provider: provider.name
      };
    } catch (error) {
      console.error(`${provider.name} failed:`, error.message);
      errors.push(provider.name);
    }
  }

  throw new Error(
    `All AI providers failed (${errors.join(", ")}). Try again later.`
  );
}


// =====================================
// DATA CLEANING
// =====================================

function cleanString(value, maxLength = 2000) {
  return typeof value === "string"
    ? value.trim().slice(0, maxLength)
    : "";
}

function cleanList(value, maxItems = 12, maxLength = 300) {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, maxItems)
    .map(item => cleanString(item, maxLength))
    .filter(Boolean);
}

const VISUAL_TYPES = new Set([
  "flow",
  "cycle",
  "comparison",
  "labeled",
  "timeline",
  "none"
]);

function cleanVisual(value) {
  if (!value || typeof value !== "object") {
    return {
      type: "none",
      title: "",
      nodes: [],
      edges: [],
      bullets: []
    };
  }

  const nodes = Array.isArray(value.nodes)
    ? value.nodes.slice(0, 10).map((node, index) => ({
        id: cleanString(node?.id, 40) || `node-${index + 1}`,
        label: cleanString(node?.label, 100),
        detail: cleanString(node?.detail, 180)
      }))
    : [];

  const validIds = new Set(nodes.map(node => node.id));

  const edges = Array.isArray(value.edges)
    ? value.edges.slice(0, 14)
        .filter(edge =>
          validIds.has(edge?.from) &&
          validIds.has(edge?.to)
        )
        .map(edge => ({
          from: cleanString(edge.from, 40),
          to: cleanString(edge.to, 40),
          label: cleanString(edge.label, 80)
        }))
    : [];

  return {
    type: VISUAL_TYPES.has(value.type) ? value.type : "none",
    title: cleanString(value.title, 120),
    nodes,
    edges,
    bullets: cleanList(value.bullets, 6, 180)
  };
}

function cleanSegments(value) {
  if (!Array.isArray(value)) return [];

  return value.slice(0, 16).map((segment, index) => ({
    id: cleanString(segment?.id, 40) || `segment-${index + 1}`,
    heading: cleanString(segment?.heading, 160),
    narration: cleanString(segment?.narration, 3500),
    durationSeconds: Math.min(
      180,
      Math.max(15, Number(segment?.durationSeconds) || 45)
    ),
    visual: cleanVisual(segment?.visual),
    drawingSteps: cleanList(segment?.drawingSteps, 10, 250),
    highlightTerms: cleanList(segment?.highlightTerms, 10, 100)
  })).filter(segment => segment.heading && segment.narration);
}

function cleanLesson(raw) {
  const sections = Array.isArray(raw?.sections)
    ? raw.sections.slice(0, 16).map(section => ({
        heading: cleanString(section?.heading, 160),
        explanation: cleanString(section?.explanation, 3500),
        keyPoints: cleanList(section?.keyPoints, 10, 250)
      })).filter(section => section.heading)
    : [];

  const quiz = Array.isArray(raw?.quiz)
    ? raw.quiz.slice(0, 12).map(item => ({
        question: cleanString(item?.question, 500),
        options: cleanList(item?.options, 4, 250),
        answer: cleanString(item?.answer, 250),
        explanation: cleanString(item?.explanation, 700)
      })).filter(item => item.question)
    : [];

  return {
    title: cleanString(raw?.title, 200) || "Your PDF Lesson",
    overview: cleanString(raw?.overview, 1200),
    sections,
    importantTerms: Array.isArray(raw?.importantTerms)
      ? raw.importantTerms.slice(0, 30).map(term => ({
          term: cleanString(term?.term, 120),
          meaning: cleanString(term?.meaning, 500)
        })).filter(term => term.term)
      : [],
    revisionNotes: cleanList(raw?.revisionNotes, 20, 300),
    quiz,
    segments: cleanSegments(raw?.segments)
  };
}


// =====================================
// HEALTH CHECK
// =====================================

app.get("/api/health", (_req, res) => {
  const providers = {
    gemini: Boolean(GEMINI_API_KEY),
    openrouter: Boolean(openRouterClient),
    groq: Boolean(groqClient),
    groqKeyPresent: Boolean(GROQ_API_KEY),
    openaiVoice: Boolean(speechClient)
  };

  res.json({
    ok: true,
    configured: providers.gemini || providers.openrouter || providers.groq,
    provider: "Gemini → OpenRouter → Groq",
    model: GEMINI_MODEL,
    providers
  });
});


// =====================================
// AI TUTOR CHAT
// =====================================

app.post("/api/tutor", async (req, res) => {
  try {
    const {
      messages,
      language = "auto"
    } = req.body ?? {};

    if (!Array.isArray(messages) || !messages.length) {
      return res.status(400).json({
        error: "Send at least one message."
      });
    }

    const safeMessages = messages.slice(-12).map(message => ({
      role: message.role === "assistant" ? "TUTOR" : "STUDENT",
      content: String(message.content ?? "").slice(0, 5000)
    }));

    const languageNote = language === "en"
      ? "Respond in English."
      : language === "hi"
      ? "Respond in Hindi using Devanagari script."
      : "Use the language or mixture of languages used by the student.";

    const prompt = `
You are Aha, a patient and excellent interactive school tutor.

Teach rather than simply giving answers.
Use simple age-appropriate language.
Explain one manageable idea at a time.
Ask one useful question to check understanding.
${languageNote}

Return ONLY valid JSON:

{
  "reply": "Your explanation",
  "board": [
    { "kind": "heading", "content": "Topic" },
    { "kind": "text", "content": "Explanation" },
    { "kind": "equation", "content": "Equation if needed" }
  ],
  "checkQuestion": "One short question or empty string"
}

Use 2 to 7 board items.
Allowed kinds: heading, text, equation.
Do not invent diagrams.

CONVERSATION:
${safeMessages.map(m => `${m.role}: ${m.content}`).join("\n\n")}
`;

    const { result, provider } = await askAI(prompt, 4096);

    res.json({
      reply: cleanString(result.reply, 5000) || "Let's learn this together.",
      board: Array.isArray(result.board)
        ? result.board.slice(0, 10).map(item => ({
            kind: ["heading", "text", "equation"].includes(item?.kind)
              ? item.kind
              : "text",
            content: cleanString(item?.content, 1000)
          }))
        : [],
      checkQuestion: cleanString(result.checkQuestion, 500),
      provider
    });
  } catch (error) {
    console.error("Tutor error:", error.message);
    res.status(503).json({ error: error.message });
  }
});


// =====================================
// PDF → VISUAL LESSON GENERATOR
// =====================================

app.post("/api/lesson", async (req, res) => {
  try {
    const {
      text,
      name = "Uploaded PDF",
      language = "auto"
    } = req.body ?? {};

    if (typeof text !== "string" || !text.trim()) {
      return res.status(400).json({
        error: "No PDF text was provided."
      });
    }

    if (text.length < 50) {
      return res.status(400).json({
        error: "The PDF does not contain enough readable text."
      });
    }

    if (text.length > 180000) {
      return res.status(413).json({
        error: "This PDF is too large for one lesson request. Please use a smaller PDF."
      });
    }

    const languageNote = language === "en"
      ? "Write all teaching content in English."
      : language === "hi"
      ? "Write all teaching content in Hindi using Devanagari."
      : "Use the language best suited to the document and student. Hinglish is allowed when appropriate.";

    const prompt = `
You are Aha, an excellent visual classroom teacher.

Your task is to transform the supplied PDF into a complete spoken lesson
with synchronized digital-whiteboard instructions.

DOCUMENT: ${cleanString(name, 150)}

TEACHING STYLE:
- Teach like a patient classroom teacher.
- ${languageNote}
- Explain concepts in simple, age-appropriate language.
- Follow the document as the primary source.
- Do not invent facts, definitions, dates or formulas.
- Cover the major topics and important subtopics.
- Explain difficult ideas using relatable examples.
- Preserve important formulas, definitions and keywords.
- Do not merely summarize. Teach the material.

LESSON LENGTH:
- Aim for approximately 8 to 12 minutes when the document contains enough material.
- Create 6 to 12 teaching segments when appropriate.
- Each segment should explain one connected idea.
- Estimate speaking duration realistically.
- Do not add meaningless content just to increase lesson length.
- If the document is short, make a shorter lesson.

VISUAL BOARD:
The frontend will draw diagrams using SVG.
You must provide structured data, NOT HTML, SVG, CSS or JavaScript.

Supported visual types:
- flow: a process with connected steps
- cycle: a repeating process
- comparison: two or more concepts compared
- labeled: a diagram with labeled parts
- timeline: events in sequence
- none: no diagram needed

For each segment:
- Write narration that sounds natural when spoken aloud.
- Give a suitable visual type.
- Provide short node labels and optional details.
- Connect nodes using edges.
- Provide drawingSteps in the order they should appear.
- Provide highlightTerms for important words.
- Make the visual directly support the narration.
- Do not invent visual details unsupported by the PDF.
- Use a simple visual if a complex diagram is unnecessary.

Return ONLY valid JSON using this structure:

{
  "title": "Lesson title",
  "overview": "Short introduction",
  "sections": [
    {
      "heading": "Topic heading",
      "explanation": "Detailed explanation",
      "keyPoints": ["Important point"]
    }
  ],
  "importantTerms": [
    {
      "term": "Term",
      "meaning": "Simple definition"
    }
  ],
  "revisionNotes": ["Revision note"],
  "quiz": [
    {
      "question": "Question",
      "options": ["A", "B", "C", "D"],
      "answer": "Correct option",
      "explanation": "Explanation"
    }
  ],
  "segments": [
    {
      "id": "segment-1",
      "heading": "Introduction",
      "narration": "The complete spoken explanation for this segment.",
      "durationSeconds": 60,
      "visual": {
        "type": "flow",
        "title": "Diagram title",
        "nodes": [
          {
            "id": "step-1",
            "label": "First step",
            "detail": "Short explanation"
          },
          {
            "id": "step-2",
            "label": "Second step",
            "detail": "Short explanation"
          }
        ],
        "edges": [
          {
            "from": "step-1",
            "to": "step-2",
            "label": "leads to"
          }
        ],
        "bullets": ["Important visual note"]
      },
      "drawingSteps": [
        "Draw the first object",
        "Add the next object",
        "Reveal the connecting arrow"
      ],
      "highlightTerms": ["Important term"]
    }
  ]
}

IMPORTANT:
- All segment narration must be complete and understandable on its own.
- Do not repeat the same explanation in multiple segments.
- A segment may use visual type "none" if a diagram would not help.
- Use valid node IDs in edges.
- Keep labels short enough to fit on a whiteboard.
- Use 2 to 8 nodes for most diagrams.
- Include the existing lesson sections and quiz as well as segments.
- If the source material is incomplete or truncated, state that limitation.
- Do not output Markdown or code fences.

PDF TEXT:
${text}
`;

    console.log(`Generating visual lesson for: ${cleanString(name, 100)}`);

    const { result, provider } = await askAI(prompt, 8192);
    const lesson = cleanLesson(result);

    if (!lesson.segments.length) {
      throw new Error(
        "The AI could not create usable teaching segments. Please try again."
      );
    }

    const totalDuration = lesson.segments.reduce(
      (total, segment) => total + segment.durationSeconds,
      0
    );

    res.json({
      success: true,
      lesson,
      provider,
      totalDurationSeconds: totalDuration,
      segmentCount: lesson.segments.length,
      message: "Visual lesson generated successfully."
    });

  } catch (error) {
    console.error("Lesson generation error:", error.message);

    res.status(503).json({
      error: error.message || "Lesson generation failed."
    });
  }
});


// =====================================
// OPENAI VOICE
// =====================================

app.post("/api/speech", async (req, res) => {
  try {
    if (!speechClient) {
      return res.status(503).json({
        error: "OpenAI voice service is not configured."
      });
    }

    const {
      text,
      voice = "nova",
      language = "en"
    } = req.body ?? {};

    const input = String(text || "").trim().slice(0, 4000);

    if (!input) {
      return res.status(400).json({
        error: "Speech text is empty."
      });
    }

    const allowedVoices = new Set([
      "nova", "coral", "shimmer", "onyx",
      "echo", "ash", "marin", "cedar"
    ]);

    const selectedVoice = allowedVoices.has(voice)
      ? voice
      : "nova";

    const isHindi =
      language === "hi" || /[\u0900-\u097F]/.test(input);

    const speech = await speechClient.audio.speech.create({
      model: "gpt-4o-mini-tts",
      voice: selectedVoice,
      input,
      instructions: isHindi
        ? "Speak clearly in Hindi with a warm, patient teacher-like delivery."
        : "Speak clearly in English with a warm, patient teacher-like delivery.",
      response_format: "mp3"
    });

    const buffer = Buffer.from(await speech.arrayBuffer());

    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    res.send(buffer);

  } catch (error) {
    console.error("Speech error:", error.message);

    res.status(500).json({
      error: "Voice generation failed."
    });
  }
});


// =====================================
// START SERVER
// =====================================

const PORT = Number(process.env.PORT || 8787);

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Aha Tutor API running on port ${PORT}`);
});
  
