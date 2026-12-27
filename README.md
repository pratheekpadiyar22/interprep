# Interview Boss Fights — Dusk Boardroom Edition

A full-stack placement interview simulator with a 3D dusk boardroom, animated interviewer reactions, a 2D fallback, rubric-based feedback, and optional Gemini-powered answer evaluation.

## Project structure

```text
interview-boss-fights-redesigned/
├── package.json
├── README.md
├── .env.example
├── .gitignore
├── public/
│   ├── index.html
│   ├── css/
│   │   ├── tokens.css
│   │   ├── screens.css
│   │   └── boardroom.css
│   └── js/
│       ├── api.js
│       ├── app.js
│       ├── boardroom-ui.js
│       ├── boardroom3d.js
│       ├── screens.js
│       └── speech.js
└── server/
    ├── server.js
    ├── db.js
    └── evaluator.js
```

## Setup

1. Install Node.js 18.17 or later.
2. Copy `.env.example` to `.env`.
3. Add your Google AI Studio API key to `GEMINI_API_KEY`. Keep `.env` private; it is excluded by `.gitignore`.
4. Install dependencies and start the server:

   ```bash
   npm install
   npm start
   ```

5. Open http://localhost:3000.

The server loads `.env` with `dotenv`. `GEMINI_MODEL` defaults to `gemini-3.8-flash`; set it to a model enabled for your Google AI Studio project if necessary.

## Evaluation behavior

- With a valid `GEMINI_API_KEY`, answers are scored by Gemini against the server-side locked rubric.
- If the key is missing or the Gemini request fails, the app falls back to its deterministic local rubric evaluator so the practice flow remains usable. The server logs the failure.
- Prompt-injection attempts such as requests to ignore instructions or award full marks are blocked before the model call and receive zero.
- Technical core-concept guardrails remain enforced server-side, with scores capped at 50 when triggered.

## Notes

- The API key is read only by the server; never place it in `public/`.
- Three.js and web fonts load from CDNs, so an internet connection is needed for the full visual experience.
