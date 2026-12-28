# AutoLens GPU AI Worker (`ai-worker/`)

Production FastAPI microservice powering AutoLens’s **Dual-Engine 3D Architecture**:
1. **Fast-Track AI-Enhanced 360° Digital Spin** (`pipelines/fast_spin.py`) — instant first-paint & automatic fallback (30–60s on L4 GPU, ~\$0.02–\$0.04/car).
2. **Front-Line True Free-Orbit 3D Gaussian Splatting (`.spz`)** (`pipelines/gaussian_3d.py`) — horizontal + vertical free orbit, zoom in/out, 3D-projected defect/hotspot pins (90–180s on L4/A10G GPU, ~\$0.08–\$0.16/car).
3. **Vision Intelligence** (`pipelines/vision_intel.py`) — defect segmentation, hotspot detection, multi-view PKDM/JDM trim classifier.
4. **Interior 360° Panorama Stitcher** (`pipelines/interior_pano.py`).

## Quick Local Run
```bash
cd ai-worker
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --reload --port 8000
```

## Required Environment Variables
```env
AI_WORKER_API_KEY=<shared bearer key matched by Node.js backend>
AI_WORKER_WEBHOOK_SECRET=<HMAC-SHA256 secret matched by backend/routes/aiWebhook.js>
AWS_ENDPOINT_URL_S3=<Neon S3 endpoint>
AWS_ACCESS_KEY_ID=<Neon S3 access key>
AWS_SECRET_ACCESS_KEY=<Neon S3 secret key>
AWS_REGION=us-east-1
AWS_S3_BUCKET=autolens-media
```

## Node.js Backend Env Connection
Add these in `backend/.env` when deployed:
```env
AI_WORKER_URL=https://your-modal-or-runpod-endpoint
AI_WORKER_API_KEY=<same key>
AI_WORKER_WEBHOOK_SECRET=<same HMAC secret>
PUBLIC_API_URL=https://api.autolens.pk
```

## Training Custom Pakistani Automotive Models
See `training/`:
1. `train_plate_detector.py` — 4-corner Pakistani plate keypoint detector (~3–4k images, RTX 4090 ~2–3h).
2. `train_defect_seg.py` — Two-stage CarDD/VehiDE → Pakistani hard-negative fine-tune (`imgsz=1024`, A100 ~6–10h).
3. `train_trim_classifier.py` — `ConvNeXt-Large` multi-view attention fusion (~65 sub-variants, A100 ~8–12h).
4. `train_hotspots.py` — Zero-shot Grounding DINO bootstrap + `RT-DETR-L` training.
5. `export_onnx_trt.py` — Export checkpoints to ONNX Runtime / TensorRT FP16.
