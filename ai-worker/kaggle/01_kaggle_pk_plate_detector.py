# ==============================================================================
# KAGGLE NOTEBOOK — AutoLens Model 1: Pakistani 4-Corner License Plate Detector
# ==============================================================================
# Kaggle Settings:
#   - Accelerator: GPU T4 x2 (or P100)
#   - Internet: ON
#   - Add Dataset: Your Roboflow/Kaggle PK plate dataset in YOLO-pose format
#     (or download directly with Roboflow API key in Cell 2)
#
# Expected Output (saved to /kaggle/working/autolens_plate_best.pt & .onnx):
#   - mAP@50 >= 97%, 4 corner keypoints (tl, tr, br, bl) for blur/logo homography
# ==============================================================================

# ── CELL 1: Check GPU & Install Dependencies ─────────────────────────────────
# !nvidia-smi
# !pip install -q ultralytics roboflow onnx onnxruntime-gpu

# ── CELL 2: Dataset Setup (Edit paths or Roboflow workspace/project) ─────────
import os
import yaml

DATA_DIR = "/kaggle/input/pakistani-license-plates-pose"  # <-- change to your Kaggle dataset path

# Create dataset.yaml if your dataset doesn't already include one
if os.path.exists(DATA_DIR) and not os.path.exists("/kaggle/working/pk_plates.yaml"):
    cfg = {
        "path": DATA_DIR,
        "train": "train/images",
        "val": "valid/images",
        "kpt_shape": [4, 2],  # 4 corners: (tl, tr, br, bl) with (x, y)
        "names": {0: "license_plate"},
    }
    with open("/kaggle/working/pk_plates.yaml", "w") as f:
        yaml.safe_dump(cfg, f)
    print("Wrote /kaggle/working/pk_plates.yaml")

# Optional: pull directly from Roboflow Universe instead of Kaggle Input
# from roboflow import Roboflow
# rf = Roboflow(api_key="YOUR_ROBOFLOW_KEY")
# project = rf.workspace("YOUR_WORKSPACE").project("YOUR_PROJECT")
# dataset = project.version(1).download("yolov8", location="/kaggle/working/pk_plates")

DATA_YAML = "/kaggle/working/pk_plates.yaml"

# ── CELL 3: Train 4-Corner Plate Pose Detector on Kaggle GPU ─────────────────
from ultralytics import YOLO

# Verify GPU is active before training (never train on CPU)
import torch
assert torch.cuda.is_available(), "Enable GPU in Kaggle Settings -> Accelerator -> GPU T4 x2!"
print("Using GPU:", torch.cuda.get_device_name(0))

model = YOLO("yolo11s-pose.pt")
results = model.train(
    data=DATA_YAML,
    epochs=100,
    imgsz=960,            # 960 preserves distant plates in wide walk-around frames
    batch=16,             # safe for 16GB T4 GPU
    device=0,
    optimizer="AdamW",
    lr0=1e-3,
    cos_lr=True,
    degrees=18.0,         # tilted handheld phone shots
    perspective=0.0012,   # steep 45-70° bumper angles
    shear=12.0,
    fliplr=0.5,
    hsv_v=0.35,           # sunny glare & shaded showroom lots
    mosaic=0.7,
    patience=20,
    project="/kaggle/working/runs",
    name="pk_plate_pose",
)

# ── CELL 4: Validate & Export Best Weights (.pt + .onnx) ─────────────────────
import shutil

best_pt = "/kaggle/working/runs/pk_plate_pose/weights/best.pt"
metrics = YOLO(best_pt).val(data=DATA_YAML, imgsz=960, device=0)
print("Box mAP50:", metrics.box.map50, "Pose mAP50:", metrics.pose.map50)

onnx_path = YOLO(best_pt).export(format="onnx", imgsz=960, half=True, simplify=True)
shutil.copy(best_pt, "/kaggle/working/autolens_plate_best.pt")
print("Saved ready-to-download artifacts:")
print("  /kaggle/working/autolens_plate_best.pt")
print(" ", onnx_path)
