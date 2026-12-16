# Will & Radar

> **GitHub Repository Description (copy into GitHub repo Settings → About):**  
> Real-time 3D/2D meteorological radar, 18-model NWP atmospheric engine, 9 live OSINT feeds, infrastructure RECON suite, and Arthur—a Schopenhauerian Jarvis copilot powered by in-browser SmolLM2, Gemini fallback, and Sherpa-ONNX TTS.

---

## Core Capabilities

- **Geospatial Weather & Radar Engine**: Interactive Three.js 3D satellite globe and Leaflet-free high-DPI 2D canvas map supporting 12 Ventusky-style meteorological layers, 18 NWP forecast models, 6 altitude pressure levels, live RainViewer radar composites, animated wind streamlines, 4 hPa isobars, and solar day/night terminator.
- **Real Satellite & OpenStreetMap Basemaps**: Server-proxied CORS-safe tiles for Esri World Imagery, NASA VIIRS Daily True Color, NASA Blue Marble, NASA Black Marble night lights, OpenStreetMap, OpenTopoMap, CARTO Dark Matter, and 50m/10m Natural Earth vector coastlines.
- **9 Live OSINT Geospatial Feeds**: OpenSky aviation telemetry, SGP4 orbital satellite tracking, strategic maritime corridors, USGS seismic monitoring, wildfire thermal detections, public traffic/corridor cams, geopolitical alerts, NOAA Space Weather + GNSS jamming zones, and subsea fiber cables + BGP outages.
- **10+ Built-In Infrastructure RECON & Tactical Tools**: DNS, RDAP/WHOIS, SSL (`crt.sh`), IP/ASN, Shodan InternetDB ports/CVEs, Abuse.ch URLhaus threat IOC reputation, SPF/DMARC email posture, Wayback Machine history, NIST NVD CVE search, HTTP probe, Great-Circle distance ruler, radius proximity scan, dual-NWP model comparison, and MCP bundle export.
- **Arthur (Schopenhauerian Jarvis Copilot)**: Hybrid inference via in-browser ONNX `SmolLM2` (`@huggingface/transformers`), local Ollama bridge, or resilient server-side Gemini (`gemini-4-hydrogen` with `gemini-3.5-flash-lite` fallback), paired with Sherpa-ONNX / Web Speech TTS, speech-to-text commands, and procedural Web Audio idle whistling.
- **Unified Billing & REST API Keys**: Centralized subscription, checkout, invoice ledger, and SHA-256 authenticated Bearer API keys (`/api/v1/telemetry`), with optional server-side Stripe Checkout & webhook verification.

## Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Three.js, TopoJSON (`world-atlas`), `satellite.js`, `@huggingface/transformers`, Lucide Icons
- **Backend**: Node.js, Express, `tsx`, `@google/genai`

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and configure secrets as needed:
   ```bash
   cp .env.example .env
   ```
   - `GEMINI_API_KEY`: Enables server-side Gemini briefings and Arthur cloud fallback.
   - `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_ENTERPRISE`: Optional server-side Stripe Checkout & webhook secrets (when omitted, the built-in Unified Billing Gateway handles checkout previews).
3. Start development server on port `3000`:
   ```bash
   npm run dev
   ```
4. Build and type-check:
   ```bash
   npm run lint && npm run build
   ```
