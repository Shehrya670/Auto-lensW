"""
AutoLens GPU AI Worker — FastAPI Microservice (Phase 10D)

Endpoints matching the Node.js backend adapters:
  GET  /health             GPU / stack capability probe
  POST /jobs/gaussian-3d   Async 3D Gaussian Splatting (.spz) training + HMAC callback
  POST /plate-mask         Single-frame Pakistani plate blur / dealer logo endpoint
  POST /virtual-studio     Single-frame BiRefNet/SAM 2 + studio backdrop composite
  POST /analyze            CV Defect, Hotspot & Multi-View Trim analysis
"""
import os
import uuid
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from pipelines.gaussian_3d import execute_gaussian_3d_job, has_gpu_3dgs_stack
from pipelines.vision_intel import analyze_vehicle_frames, load_model_manifest

load_dotenv()

app = FastAPI(title="AutoLens AI Worker", version="1.0.0")


def verify_api_key(authorization: Optional[str] = Header(default=None)) -> None:
    expected = os.getenv("AI_WORKER_API_KEY", "").strip()
    if not expected:
        return
    if authorization != f"Bearer {expected}":
        raise HTTPException(status_code=401, detail="Invalid AI_WORKER_API_KEY")


class GaussianJobRequest(BaseModel):
    vehicle_id: int = Field(..., ge=1)
    job_id: Optional[int] = Field(default=None, ge=1)
    frames: List[Dict[str, Any]] = Field(default_factory=list)
    video_url: Optional[str] = None
    callback_url: Optional[str] = None
    hotspot_pins: Optional[List[Dict[str, Any]]] = None
    defect_pins: Optional[List[Dict[str, Any]]] = None


class VisionFrameRequest(BaseModel):
    image_url: str
    mode: Optional[str] = "blur"
    studio_mode: Optional[str] = "studio_clean"
    theme: Optional[str] = "autolens_forest_ivory"
    dealer_logo_url: Optional[str] = None


class AnalyzeRequest(BaseModel):
    vehicle_id: Optional[int] = None
    frames: List[Dict[str, Any]] = Field(default_factory=list)
    claimed_variant: Optional[str] = ""


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "autolens-ai-worker",
        "stack_3dgs": has_gpu_3dgs_stack(),
        "models": load_model_manifest(),
    }


@app.post("/jobs/gaussian-3d", dependencies=[Depends(verify_api_key)])
async def enqueue_gaussian_3d(req: GaussianJobRequest, background_tasks: BackgroundTasks) -> Dict[str, Any]:
    worker_job_id = f"gs3d_{uuid.uuid4().hex[:16]}"
    background_tasks.add_task(
        execute_gaussian_3d_job,
        vehicle_id=req.vehicle_id,
        job_id=req.job_id,
        worker_job_id=worker_job_id,
        frames=req.frames,
        callback_url=req.callback_url,
        hotspot_pins=req.hotspot_pins,
        defect_pins=req.defect_pins,
    )
    return {
        "accepted": True,
        "worker_job_id": worker_job_id,
        "vehicle_id": req.vehicle_id,
        "engine": "gsplat_spz",
    }


@app.post("/plate-mask", dependencies=[Depends(verify_api_key)])
def plate_mask(req: VisionFrameRequest) -> Dict[str, Any]:
    # Wire trained 4-corner Pakistani plate detector + apply_plate_privacy_pil here
    return {
        "masked_url": f"{req.image_url}{'&' if '?' in req.image_url else '?'}plate_mask={req.mode}",
        "provider": "ai_worker_stub",
    }


@app.post("/virtual-studio", dependencies=[Depends(verify_api_key)])
def virtual_studio(req: VisionFrameRequest) -> Dict[str, Any]:
    # Wire SAM 2.1 / BiRefNet-HR + Depth Anything V2 + composite_virtual_studio here
    return {
        "studio_url": f"{req.image_url}{'&' if '?' in req.image_url else '?'}studio={req.studio_mode}",
        "provider": "ai_worker_stub",
    }


@app.post("/analyze", dependencies=[Depends(verify_api_key)])
def analyze(req: AnalyzeRequest) -> Dict[str, Any]:
    return analyze_vehicle_frames(req.frames, claimed_variant=req.claimed_variant or "")
