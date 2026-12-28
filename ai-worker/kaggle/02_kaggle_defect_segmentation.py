# ==============================================================================
# KAGGLE NOTEBOOK — AutoLens Model 2: Exterior Defect Segmentation (2-Stage)
# ==============================================================================
# Kaggle Settings:
#   - Accelerator: GPU T4 x2 (or P100)
#   - Internet: ON
#   - Add Dataset:
#       Stage 1: CarDD (~4k images) + VehiDE (~13.9k) in YOLO-seg format
#       Stage 2: 2,000-3,000 Pakistani car frames (>= 35% CLEAN glossy panels
#                as hard negatives so paint reflections aren't flagged as dents!)
#
# Classes (exact match to AutoLens PostgreSQL `vehicle_defects` schema):
#   0: dent   1: scratch   2: scuff   3: cracked_lens   4: panel_gap
# ==============================================================================

# ── CELL 1: Install & Verify GPU ─────────────────────────────────────────────
# !nvidia-smi
# !pip install -q ultralytics onnx onnxruntime-gpu

import shutil
import torch
import yaml
from ultralytics import YOLO

assert torch.cuda.is_available(), "Enable GPU in Kaggle Settings -> Accelerator -> GPU T4 x2!"
print("Using GPU:", torch.cuda.get_device_name(0))

# ── CELL 2: Create Stage 1 & Stage 2 YAML Configs ────────────────────────────
CLASSES = {
    0: "dent",
    1: "scratch",
    2: "scuff",
    3: "cracked_lens",
    4: "panel_gap",
}

stage1_yaml = "/kaggle/working/defects_stage1.yaml"
with open(stage1_yaml, "w") as f:
    yaml.safe_dump({
        "path": "/kaggle/input/cardd-vehide-autolens",  # <-- change to your Stage 1 dataset path
        "train": "train/images",
        "val": "valid/images",
        "names": CLASSES,
    }, f)

stage2_yaml = "/kaggle/working/defects_stage2_pk.yaml"
with open(stage2_yaml, "w") as f:
    yaml.safe_dump({
        "path": "/kaggle/input/autolens-pk-defects-hardneg",  # <-- change to your PK Stage 2 dataset path
        "train": "train/images",
        "val": "valid/images",
        "names": CLASSES,
    }, f)

# ── CELL 3: Stage 1 — Pre-train on Public Car Damage (CarDD + VehiDE) ────────
# NOTE: imgsz=1024 is critical; 640 loses hairline scratches!
model_s1 = YOLO("yolo11m-seg.pt")
model_s1.train(
    data=stage1_yaml,
    epochs=80,
    imgsz=1024,
    batch=8,              # safe for 16GB T4 GPU at 1024px (use batch=16 on T4x2 DDP)
    device=0,
    optimizer="AdamW",
    lr0=1e-3,
    cos_lr=True,
    copy_paste=0.25,
    hsv_v=0.35,
    degrees=10.0,
    patience=15,
    project="/kaggle/working/runs",
    name="defect_stage1",
)

s1_best = "/kaggle/working/runs/defect_stage1/weights/best.pt"
shutil.copy(s1_best, "/kaggle/working/autolens_defect_stage1.pt")

# ── CELL 4: Stage 2 — Fine-Tune on Pakistani Showrooms + Glossy Hard Negatives
# Run this once your Pakistani dataset is attached in Kaggle Input!
import os
if os.path.exists("/kaggle/input/autolens-pk-defects-hardneg"):
    model_s2 = YOLO(s1_best)
    model_s2.train(
        data=stage2_yaml,
        epochs=50,
        imgsz=1024,
        batch=8,
        device=0,
        optimizer="AdamW",
        lr0=3e-4,         # lower LR preserves Stage 1 defect representations
        cos_lr=True,
        copy_paste=0.10,
        hsv_v=0.40,       # harsh sunlight & tube-light glare invariance
        patience=15,
        project="/kaggle/working/runs",
        name="defect_stage2_pk",
    )
    final_pt = "/kaggle/working/runs/defect_stage2_pk/weights/best.pt"
else:
    print("Stage 2 PK dataset not mounted yet — exporting Stage 1 checkpoint.")
    final_pt = s1_best

# ── CELL 5: Validate & Export ONNX FP16 ──────────────────────────────────────
metrics = YOLO(final_pt).val(data=stage1_yaml, imgsz=1024, device=0)
print("Mask mAP50:", metrics.seg.map50, "Mask mAP50-95:", metrics.seg.map)

onnx_path = YOLO(final_pt).export(format="onnx", imgsz=1024, half=True, simplify=True)
shutil.copy(final_pt, "/kaggle/working/autolens_defect_best.pt")
print("Ready to download:")
print("  /kaggle/working/autolens_defect_best.pt")
print(" ", onnx_path)
