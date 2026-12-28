# AutoLens — AI-Powered 3D Automotive Showroom & Verification Platform (Pakistan)

AutoLens is a full-stack B2B SaaS + Consumer Verified Marketplace built for Pakistan’s C2C car sellers and B2B automotive dealerships. A 3-minute guided smartphone walkaround transforms any car into a shareable zero-app 360° digital twin (`autolens.pk/car/:slug`), complete with tamper-evident proof shots, AI exterior defect mapping, bilingual Urdu/English guided audio tours, direct Japanese (JDM) auction chassis verification, hybrid Pakistani Excise OCR, and provincial Filer vs. Non-Filer on-road cost estimation.

---

## Implemented Modules (Phases 0 – 9)

| Phase | Module | Highlights |
|---|---|---|
| **Phase 0** | Core Auth & Brand Foundation | Hardened JWT auth (`token_version` revocation), Forgot/Reset Password with SHA-256 tokens, AutoLens brand system, Docker/K8s secret hygiene |
| **Phase 1** | **Module B:** 3D Digital Twin & Zero-App Web Player | `/car/:slug` & `/embed/car/:slug` responsive 360° exterior spin (1x–4x zoom), Interior 360° panorama, feature & tamper-evident proof hotspots, WhatsApp CTA, Share/QR/Embed kit, Open Graph previews |
| **Phase 2** | **Module A:** Guided Capture Studio & Upload Queue | `/capture` AR body-silhouette overlay, horizon tilt HUD, live-camera anti-spoofing liveness validation, 30s Key Proof Shots, document scanner, IndexedDB offline draft autosave, SHA-256 resumable chunked uploads |
| **Phase 3** | Cloud AI Processing Pipeline | 6-stage async orchestrator with 3x retry backoff, graceful partial degradation, C2C license plate privacy blur / B2B logo plate overlay, AI Virtual Studio backdrop, `< 5 min` SLA telemetry |
| **Phase 4** | **Module C:** CV Condition Mapping & Trim Classifier | Multi-frame defect deduplication, toggleable Condition Map pins, `AI Trim Confirmed` / mismatch badge gating, tamper-proof seller `DELETE` `403`, attributed Seller Notes & Admin false-positive disputes |
| **Phase 5** | **Module D:** Bilingual Urdu/English AI Voiceover | Grounded 30–45s Urdu & English narration, WebVTT subtitles, synchronized 3D camera panning & interior switch with instant manual override + `Resume Auto-Tour`, max-3 regeneration quota |
| **Phase 6** | **Module E:** JDM Chassis Lookup, Excise OCR & QR Cert | Standalone `/verify-chassis` tool, English/Urdu Japanese symbol decoder (`A1`–`A3`, `U1`–`U3`, `W1`–`W3`, `X`/`XX`), odometer rollback & forged-grade detection, private vault PII redaction, printable single-page PDF/QR certificate |
| **Phase 7** | **Module F:** B2B Dealer Storefront, Team & Telemetry | Public `/dealer/:slug` Virtual Showroom Microsites, team seat quota enforcement, white-label tier entitlements with clean downgrade fallback, 3D buyer telemetry analytics (`7d`/`30d`/`90d`) |
| **Phase 8** | **Module G:** 3D Marketplace, Tax Estimator & Alerts | `/3d-marketplace` 3D-only verified feed + 3-car comparison, provincial Filer/Non-Filer tax calculator (ICT, Punjab, Sindh, KP), explainable Market Price Benchmark, `/buyer/alerts` saved searches (max 10, 24h anti-spam dedup), listing reports |
| **Phase 9** | Platform Admin Console & CI/CD Hardening | `/admin/*` moderation console (Needs Attention Queue, dealer approve/suspend with mandatory notes, signed vault URLs `<= 10m`, CV dispute/report resolution, taxonomy & tax schedule CRUD, audit log), `npm run admin:create` CLI, Jenkins test/build gate, Nginx security headers |

---

## Quick Start (Local Development)

1. **Install dependencies:**
   ```bash
   npm --prefix backend install
   npm --prefix frontend install
   ```
2. **Configure `backend/.env`** (copy `backend/.env.example` and enter your local PostgreSQL credentials & `JWT_SECRET`).
3. **Run database migrations & demo seed:**
   ```bash
   npm run db:migrate
   npm run db:seed
   ```
4. **Provision your first Platform Admin (CLI only):**
   ```bash
   npm run admin:create -- --email admin@autolens.pk --name "Platform Admin"
   ```
5. **Run both Backend (`:5000`) & Frontend (`:3000`):**
   ```bash
   npm run dev
   ```

## Testing & Verification

```bash
npm run test:backend          # Backend Jest + Supertest suites
CI=true npm run test:frontend # Frontend Jest + React Testing Library suites
CI=true npm run build         # Production React build (zero warnings)
```

## Security Notice — Key Rotation Runbook
- `*.pem` is excluded via `.gitignore`. If an older commit (`bf62fb9`) previously contained `Autolens.pem` for an active AWS EC2 instance, rotate the EC2 SSH key pair immediately and rewrite git history (`git filter-repo --path Autolens.pem --invert-paths`) before force-pushing.
- Never commit `backend/.env` or Kubernetes secrets; use `kubernetes/secrets.example.yaml` as a template with `kubectl apply`.

---
*Full functional requirements specification: [`docs/AutoLens_Functional_Requirements.docx`](docs/AutoLens_Functional_Requirements.docx) · Phase plan: [`docs/AUTOLENS_PHASES.md`](docs/AUTOLENS_PHASES.md).*
