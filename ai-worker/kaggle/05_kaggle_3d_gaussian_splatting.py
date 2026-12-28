# ==============================================================================
# KAGGLE NOTEBOOK — AutoLens True Free-Orbit 3D Gaussian Splatting Trainer
# ==============================================================================
# Converts ANY 30-60s smartphone walk-around car video into a real volumetric
# 3D Gaussian Splat (.ply + compressed .spz) that loads directly in AutoLens's
# Front-Line GaussianSplatViewer.js (Three.js + Spark 2.5)!
#
# Kaggle Settings:
#   - Accelerator: GPU T4 x2 (or P100)
#   - Internet: ON
#   - Add Dataset: Your walk-around car MP4 video (e.g. /kaggle/input/my-car/walkaround.mp4)
# ==============================================================================

# ── CELL 1: Install System Tools & GPU Packages ──────────────────────────────
# !nvidia-smi
# !apt-get -qq update && apt-get -qq install -y ffmpeg colmap
# !pip install -q gsplat pillow numpy opencv-python-headless
# Optional (for 10x smaller .spz compression right on Kaggle):
# !pip install -q git+https://github.com/nianticlabs/spz.git

# ── CELL 2: Extract 90-120 Sharp Walk-Around Frames From Video ───────────────
import os
import subprocess
from pathlib import Path

import cv2
import numpy as np
import torch

assert torch.cuda.is_available(), "Enable GPU in Kaggle Settings -> Accelerator -> GPU T4 x2!"
print("Using GPU:", torch.cuda.get_device_name(0))

VIDEO_PATH = "/kaggle/input/my-car-walkaround/car.mp4"   # <-- change to your video path
WORK_DIR = Path("/kaggle/working/car_3dgs")
IMG_DIR = WORK_DIR / "images"
SPARSE_DIR = WORK_DIR / "sparse"
IMG_DIR.mkdir(parents=True, exist_ok=True)
SPARSE_DIR.mkdir(parents=True, exist_ok=True)

# Extract ~2 frames/sec resized to max width 1280px (sweet spot for glossy cars + fast training)
subprocess.run([
    "ffmpeg", "-y", "-i", VIDEO_PATH,
    "-vf", "fps=2,scale=1280:-2",
    "-q:v", "2",
    str(IMG_DIR / "frame_%04d.jpg"),
], check=True)
print("Extracted frames:", len(list(IMG_DIR.glob("*.jpg"))))

# ── CELL 3: Run COLMAP Headless SfM (Camera Pose Recovery) ───────────────────
DB_PATH = WORK_DIR / "database.db"
os.environ["QT_QPA_PLATFORM"] = "offscreen"

subprocess.run([
    "colmap", "feature_extractor",
    "--database_path", str(DB_PATH),
    "--image_path", str(IMG_DIR),
    "--ImageReader.single_camera", "1",
    "--ImageReader.camera_model", "OPENCV",
    "--SiftExtraction.use_gpu", "1",
], check=True)

subprocess.run([
    "colmap", "sequential_matcher",
    "--database_path", str(DB_PATH),
    "--SequentialMatching.loop_detection", "1",
    "--SiftMatching.use_gpu", "1",
], check=True)

subprocess.run([
    "colmap", "mapper",
    "--database_path", str(DB_PATH),
    "--image_path", str(IMG_DIR),
    "--output_path", str(SPARSE_DIR),
], check=True)

print("COLMAP reconstruction complete:", list((SPARSE_DIR / "0").glob("*.bin")))

# ── CELL 4: Train 3D Gaussian Splatting Using gsplat (Apache 2.0) ────────────
# Uses gsplat's official high-speed trainer (7,000-15,000 steps ~ 2-4 min on T4 GPU!)
# !git clone --depth 1 https://github.com/nerfstudio-project/gsplat.git /kaggle/working/gsplat_repo
# !pip install -q -r /kaggle/working/gsplat_repo/examples/requirements.txt

# Run gsplat MCMC trainer (great on cars, fewer floaters, saves .ply checkpoint!)
subprocess.run([
    "python3", "/kaggle/working/gsplat_repo/examples/simple_trainer.py", "mcmc",
    "--data_dir", str(WORK_DIR),
    "--data_factor", "1",
    "--result_dir", str(WORK_DIR / "out"),
    "--max_steps", "12000",
    "--save_ply",
    "--disable_viewer",
], check=True)

ply_files = list((WORK_DIR / "out").rglob("*.ply"))
print("Trained Gaussian Splat PLY:", ply_files)

# ── CELL 5: Compress .ply -> .spz (10x Smaller for Pakistani 4G!) ────────────
# Upload the resulting `model.spz` to Neon S3:
#   public/vehicles/{vehicleId}/3d/model.spz
# and POST the URL to /api/internal/ai-worker/callback (or set in vehicle_3d_models)!
#
# In Python (when nianticlabs/spz is installed):
#   import spz
#   cloud = spz.load_spz(str(ply_files[0]))  # or convert via Spark CLI:
#
# Even easier with Node.js (using @sparkjsdev/spark already in AutoLens frontend!):
#   npx node -e "..." or convert using https://sparkjs.dev/ tools.
print("Download your .ply / .spz from /kaggle/working/car_3dgs/out/")
