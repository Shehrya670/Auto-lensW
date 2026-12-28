# ==============================================================================
# KAGGLE NOTEBOOK — AutoLens Model 4: Feature Hotspot Detector
#                   (Zero-Shot Grounding DINO Auto-Label -> Detector Training)
# ==============================================================================
# Kaggle Settings:
#   - Accelerator: GPU T4 x2 (or P100)
#   - Internet: ON
# ==============================================================================

# ── CELL 1: Install & Verify GPU ─────────────────────────────────────────────
# !nvidia-smi
# !pip install -q transformers torch torchvision pillow ultralytics

import json
from pathlib import Path

import torch
import yaml
from PIL import Image
from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor

assert torch.cuda.is_available(), "Enable GPU in Kaggle Settings -> Accelerator -> GPU T4 x2!"
DEVICE = "cuda"

CLASSES = [
    "sunroof",
    "alloy_rim",
    "led_headlamp",
    "fog_lamp",
    "parking_sensor",
    "shark_fin_antenna",
    "rear_spoiler",
    "push_start",
    "multimedia_steering",
    "infotainment_screen",
]

PROMPT = ". ".join([
    "car sunroof", "alloy wheel rim", "led headlight", "fog lamp",
    "parking sensor", "shark fin antenna", "rear spoiler",
    "push start button", "steering wheel controls", "infotainment touchscreen",
]) + "."

# ── CELL 2: Zero-Shot Auto-Labeling Bootstrap (Saves Weeks of Manual Labeling)
def autolabel_folder(images_dir: str, out_labels_dir: str, score_thresh: float = 0.28):
    model_id = "IDEA-Research/grounding-dino-base"
    processor = AutoProcessor.from_pretrained(model_id)
    model = AutoModelForZeroShotObjectDetection.from_pretrained(model_id).to(DEVICE)

    Path(out_labels_dir).mkdir(parents=True, exist_ok=True)
    img_paths = sorted([p for p in Path(images_dir).iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}])

    for img_path in img_paths:
        image = Image.open(img_path).convert("RGB")
        w, h = image.size
        inputs = processor(images=image, text=PROMPT, return_tensors="pt").to(DEVICE)
        with torch.no_grad():
            outputs = model(**inputs)
        results = processor.post_process_grounded_object_detection(
            outputs, inputs.input_ids, box_threshold=score_thresh, text_threshold=0.25, target_sizes=[(h, w)]
        )[0]

        lines = []
        for box, label in zip(results["boxes"], results["labels"]):
            lbl = label.lower()
            cls_idx = next(
                (i for i, name in enumerate(CLASSES) if name.split("_")[0] in lbl),
                None,
            )
            if cls_idx is None:
                continue
            x1, y1, x2, y2 = box.tolist()
            xc = ((x1 + x2) / 2) / w
            yc = ((y1 + y2) / 2) / h
            bw = (x2 - x1) / w
            bh = (y2 - y1) / h
            lines.append(f"{cls_idx} {xc:.6f} {yc:.6f} {bw:.6f} {bh:.6f}")

        (Path(out_labels_dir) / f"{img_path.stem}.txt").write_text("\n".join(lines))
    print(f"Auto-labeled {len(img_paths)} frames into {out_labels_dir}. Review in CVAT before final training!")


# Example call (uncomment when unlabeled frames are mounted):
# autolabel_folder("/kaggle/input/autolens-unlabeled-frames", "/kaggle/working/autolabels")

# ── CELL 3: Train Feature Hotspot Detector (RT-DETR-L Apache 2.0 or YOLO11m) ─
from ultralytics import RTDETR

hotspots_yaml = "/kaggle/working/hotspots.yaml"
with open(hotspots_yaml, "w") as f:
    yaml.safe_dump({
        "path": "/kaggle/input/autolens-hotspots-verified",  # <-- CVAT-reviewed dataset
        "train": "train/images",
        "val": "valid/images",
        "names": {i: name for i, name in enumerate(CLASSES)},
    }, f)

# Apache-2.0 RT-DETR-L (no AGPL license fees!)
detector = RTDETR("rtdetr-l.pt")
detector.train(
    data=hotspots_yaml,
    epochs=80,
    imgsz=640,
    batch=16,
    device=0,
    optimizer="AdamW",
    lr0=2e-4,
    cos_lr=True,
    patience=15,
    project="/kaggle/working/runs",
    name="hotspots_rtdetr_l",
)
detector.export(format="onnx", imgsz=640, half=True, simplify=True)
print("Saved -> /kaggle/working/runs/hotspots_rtdetr_l/weights/best.pt & best.onnx")
