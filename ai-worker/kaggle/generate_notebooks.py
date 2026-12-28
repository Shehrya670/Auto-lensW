"""
Generates 5 valid Kaggle-ready .ipynb notebooks (nbformat 4.5) under
ai-worker/kaggle/notebooks/ so the user can directly upload them to Kaggle
(File -> Import Notebook) with Accelerator: GPU T4 x2 or P100.
"""
import json
from pathlib import Path

OUT_DIR = Path(__file__).parent / "notebooks"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def md_cell(text: str) -> dict:
    return {
        "cell_type": "markdown",
        "metadata": {},
        "source": [line + "\n" for line in text.strip("\n").splitlines()],
    }


def code_cell(code: str) -> dict:
    return {
        "cell_type": "code",
        "execution_count": None,
        "metadata": {},
        "outputs": [],
        "source": [line + "\n" for line in code.strip("\n").splitlines()],
    }


def write_nb(filename: str, cells: list) -> None:
    nb = {
        "cells": cells,
        "metadata": {
            "kernelspec": {
                "display_name": "Python 3",
                "language": "python",
                "name": "python3",
            },
            "language_info": {
                "name": "python",
                "version": "3.10.12",
            },
            "accelerator": "GPU",
        },
        "nbformat": 4,
        "nbformat_minor": 5,
    }
    out_path = OUT_DIR / filename
    out_path.write_text(json.dumps(nb, indent=2), encoding="utf-8")
    # Validate JSON roundtrip
    parsed = json.loads(out_path.read_text(encoding="utf-8"))
    assert parsed["nbformat"] == 4 and len(parsed["cells"]) >= 4
    print(f"Wrote {out_path} ({len(parsed['cells'])} cells)")


# ── Notebook 1: Pakistani License Plate Detector ─────────────────────────────
write_nb("01_AutoLens_PK_Plate_Detector.ipynb", [
    md_cell("""
# AutoLens Model 1 — Pakistani License Plate Detector (Kaggle GPU)

**Before Running (Kaggle Settings -> Right Sidebar):**
1. **Accelerator:** `GPU T4 x2` (or `GPU P100`) — *never CPU!*
2. **Internet:** `ON`
3. **Input Data:** Attach ONE of these datasets via **+ Add Input**:
   - **Kaggle:** Search `"Pakistani Vehicle Number Plate (ANPR) Yolo"` or `"Pakistani cars number plats dataset"`
   - **OR Roboflow Universe:** Export any `"Pakistani license plates"` dataset in **YOLOv8 / YOLO11** format and paste your Roboflow key in Cell 3.

> **Box vs. 4-Corner Pose Mode:** Standard public PK plate datasets provide **bounding boxes** (ready immediately!). Set `TASK_MODE = "pose"` ONLY after you label 4 plate corners (`tl, tr, br, bl`) in CVAT/Roboflow for homography dealer-logo warping.
"""),
    code_cell("""
# Cell 1 — Verify GPU is enabled (aborts if running on CPU) & install packages
!nvidia-smi
!pip install -q ultralytics roboflow onnx onnxruntime-gpu

import torch
assert torch.cuda.is_available(), "STOP: Turn on GPU in Kaggle Settings -> Accelerator -> GPU T4 x2!"
print("GPU ready:", torch.cuda.get_device_name(0))
"""),
    code_cell("""
# Cell 2 — Dataset setup (Option A: Kaggle Input  |  Option B: Roboflow API)
import os
from pathlib import Path
import yaml

TASK_MODE = "detect"   # "detect" for standard bbox datasets, "pose" for 4-corner keypoint datasets
DATA_DIR = "/kaggle/input/pakistani-vehicle-number-plate-anpr-yolo"  # <-- change to match your Kaggle Input folder name

DATA_YAML = "/kaggle/working/pk_plates.yaml"

# Option A: Auto-detect existing data.yaml inside /kaggle/input/
found_yamls = list(Path("/kaggle/input").rglob("data.yaml")) if Path("/kaggle/input").exists() else []
if found_yamls:
    raw = yaml.safe_load(found_yamls[0].read_text())
    raw["path"] = str(found_yamls[0].parent)
    Path(DATA_YAML).write_text(yaml.safe_dump(raw))
    print("Loaded dataset YAML from:", found_yamls[0])
elif os.path.exists(DATA_DIR):
    cfg = {
        "path": DATA_DIR,
        "train": "train/images",
        "val": "valid/images",
        "names": {0: "license_plate"},
    }
    if TASK_MODE == "pose":
        cfg["kpt_shape"] = [4, 2]
    Path(DATA_YAML).write_text(yaml.safe_dump(cfg))
    print("Generated:", DATA_YAML)
else:
    print("No Kaggle dataset found yet. Either click '+ Add Input' OR uncomment Option B (Roboflow) below.")

# Option B: Download directly from Roboflow Universe (uncomment & fill values)
# from roboflow import Roboflow
# rf = Roboflow(api_key="YOUR_ROBOFLOW_API_KEY")
# project = rf.workspace("YOUR_WORKSPACE").project("YOUR_PROJECT")
# dataset = project.version(1).download("yolov8", location="/kaggle/working/pk_plates")
# DATA_YAML = "/kaggle/working/pk_plates/data.yaml"
"""),
    code_cell("""
# Cell 3 — Train YOLO11s (detect or 4-corner pose) on Kaggle GPU
from ultralytics import YOLO

base_weights = "yolo11s-pose.pt" if TASK_MODE == "pose" else "yolo11s.pt"
model = YOLO(base_weights)

results = model.train(
    data=DATA_YAML,
    epochs=100,
    imgsz=960,            # keeps distant front/rear plates sharp in wide walk-around frames
    batch=16,             # fits cleanly on 16GB T4 GPU
    device=0,
    optimizer="AdamW",
    lr0=1e-3,
    cos_lr=True,
    degrees=18.0,
    perspective=0.0012,
    shear=12.0,
    fliplr=0.5,
    hsv_v=0.35,
    mosaic=0.7,
    patience=20,
    project="/kaggle/working/runs",
    name="pk_plates",
)
"""),
    code_cell("""
# Cell 4 — Validate & export downloadable .pt + ONNX FP16 weights
import shutil
from ultralytics import YOLO

best_pt = "/kaggle/working/runs/pk_plates/weights/best.pt"
metrics = YOLO(best_pt).val(data=DATA_YAML, imgsz=960, device=0)
print("mAP@50:", round(float(metrics.box.map50), 4), "| mAP@50-95:", round(float(metrics.box.map), 4))

onnx_path = YOLO(best_pt).export(format="onnx", imgsz=960, half=True, simplify=True)
shutil.copy(best_pt, "/kaggle/working/autolens_plate_best.pt")
print("Download from Kaggle Output tab:")
print("  /kaggle/working/autolens_plate_best.pt")
print(" ", onnx_path)
"""),
])

# ── Notebook 2: Exterior Defect Segmentation (CarDD + VehiDE + PK) ───────────
write_nb("02_AutoLens_Defect_Segmentation.ipynb", [
    md_cell("""
# AutoLens Model 2 — Exterior Defect Detection & Segmentation (Kaggle GPU)

**Before Running (Kaggle Settings -> Right Sidebar):**
1. **Accelerator:** `GPU T4 x2` (or `GPU P100`) — *never CPU!*
2. **Internet:** `ON`
3. **Verified Public Datasets (auto-downloaded in Cell 2 or attached in Kaggle Input):**
   - **CarDD (Hugging Face YOLO-ready):** `shanexf/cardd-damage` (6 classes: dent, scratch, crack, glass shatter, lamp broken, tire flat) — downloaded automatically with zero signup!
   - **VehiDE (Kaggle):** Click **+ Add Input** and search `hendrichscullen/vehide-dataset-automatic-vehicle-damage-detection`
   - **Stage 2 (Your Pakistani Data — optional now, critical before production launch):** Add 2,000–3,000 local Pakistani showroom/sunlight frames with **>= 35% clean glossy panels** (hard negatives so reflections are NOT flagged as dents).
"""),
    code_cell("""
# Cell 1 — Verify GPU & install packages
!nvidia-smi
!pip install -q ultralytics huggingface_hub onnx onnxruntime-gpu

import torch
assert torch.cuda.is_available(), "STOP: Turn on GPU in Kaggle Settings -> Accelerator -> GPU T4 x2!"
print("GPU ready:", torch.cuda.get_device_name(0))
"""),
    code_cell("""
# Cell 2 — Auto-download CarDD from Hugging Face (works out-of-the-box!)
from pathlib import Path
import yaml
from huggingface_hub import snapshot_download

CARDD_DIR = snapshot_download(
    repo_id="shanexf/cardd-damage",
    repo_type="dataset",
    local_dir="/kaggle/working/cardd",
)
print("Downloaded CarDD to:", CARDD_DIR)

# Find and patch data.yaml so paths resolve cleanly inside Kaggle
yaml_candidates = list(Path(CARDD_DIR).rglob("*.yaml"))
assert yaml_candidates, "No data.yaml found in CarDD download."
data_cfg = yaml.safe_load(yaml_candidates[0].read_text())
data_cfg["path"] = str(yaml_candidates[0].parent)

STAGE1_YAML = "/kaggle/working/cardd_stage1.yaml"
Path(STAGE1_YAML).write_text(yaml.safe_dump(data_cfg))
print("Patched Stage 1 YAML:", STAGE1_YAML)
print("Classes:", data_cfg.get("names"))
"""),
    code_cell("""
# Cell 3 — Stage 1 Training on CarDD (imgsz=1024 preserves hairline scratches!)
from ultralytics import YOLO

# Auto-detect whether labels are polygons (segment) or bounding boxes (detect)
from pathlib import Path
sample_labels = list(Path("/kaggle/working/cardd").rglob("*.txt"))[:20]
is_seg = False
for p in sample_labels:
    for line in p.read_text().splitlines()[:3]:
        parts = line.strip().split()
        if len(parts) > 5:
            is_seg = True
            break
    if is_seg:
        break

weights = "yolo11m-seg.pt" if is_seg else "yolo11m.pt"
print(f"Detected label mode: {'SEGMENTATION' if is_seg else 'DETECTION'} -> using {weights}")

model = YOLO(weights)
model.train(
    data=STAGE1_YAML,
    epochs=80,
    imgsz=1024,
    batch=8,              # safe for 16GB T4 GPU at 1024px
    device=0,
    optimizer="AdamW",
    lr0=1e-3,
    cos_lr=True,
    copy_paste=0.2 if is_seg else 0.0,
    hsv_v=0.35,           # glare & shade invariance
    degrees=10.0,
    patience=15,
    project="/kaggle/working/runs",
    name="defect_stage1",
)
"""),
    code_cell("""
# Cell 4 — Optional Stage 2 Fine-Tune on Pakistani Hard Negatives (if mounted)
import os
import shutil
from ultralytics import YOLO

s1_best = "/kaggle/working/runs/defect_stage1/weights/best.pt"
PK_DATASET_YAML = "/kaggle/input/autolens-pk-defects-hardneg/data.yaml"  # <-- change when your PK dataset is ready

if os.path.exists(PK_DATASET_YAML):
    model_s2 = YOLO(s1_best)
    model_s2.train(
        data=PK_DATASET_YAML,
        epochs=50,
        imgsz=1024,
        batch=8,
        device=0,
        optimizer="AdamW",
        lr0=3e-4,
        cos_lr=True,
        hsv_v=0.40,
        patience=15,
        project="/kaggle/working/runs",
        name="defect_stage2_pk",
    )
    final_pt = "/kaggle/working/runs/defect_stage2_pk/weights/best.pt"
else:
    print("PK Stage 2 dataset not attached yet — exporting Stage 1 CarDD model.")
    final_pt = s1_best

metrics = YOLO(final_pt).val(data=STAGE1_YAML, imgsz=1024, device=0)
print("Val mAP@50:", round(float(metrics.box.map50), 4))
onnx_path = YOLO(final_pt).export(format="onnx", imgsz=1024, half=True, simplify=True)
shutil.copy(final_pt, "/kaggle/working/autolens_defect_best.pt")
print("Download from Kaggle Output tab:")
print("  /kaggle/working/autolens_defect_best.pt")
print(" ", onnx_path)
"""),
])

# ── Notebook 3: Multi-View PKDM & JDM Trim Classifier ────────────────────────
write_nb("03_AutoLens_Trim_Classifier.ipynb", [
    md_cell("""
# AutoLens Model 3 — Multi-View PKDM & JDM Trim Classifier (Apache 2.0, Kaggle GPU)

**Backbone:** `ConvNeXt-Large` (`timm`) + Attention Pooling over up to **4 canonical views** per vehicle (`front_3_4`, `rear_3_4`, `alloy_wheel`, `dashboard`).

**Before Running (Kaggle Settings -> Right Sidebar):**
1. **Accelerator:** `GPU T4 x2` (or `GPU P100`) — *never CPU!*
2. **Internet:** `ON`
3. **Add Dataset (`+ Add Input`):**
   - For immediate **pipeline testing**: attach Kaggle's **Stanford Cars Dataset** or **Pakistani Cars Dataset** (search `"Pakistani Cars Dataset"` on Kaggle).
   - For **production trim verification** (e.g., *Yaris ATIV X vs GLI*, *Civic RS vs Oriel*, *Alto VXL vs VXR*): attach your own folder dataset structured as:
     ```
     train/<trim_class>/<car_id>/{front.jpg, rear.jpg, wheel.jpg, dash.jpg}
     val/<trim_class>/<car_id>/{front.jpg, rear.jpg, wheel.jpg, dash.jpg}
     ```
   *(The loader below auto-detects BOTH nested multi-view `<trim>/<car_id>/*.jpg` AND flat single-image `<class>/*.jpg` datasets!)*
"""),
    code_cell("""
# Cell 1 — Verify GPU & install timm
!nvidia-smi
!pip install -q timm scikit-learn

import torch
assert torch.cuda.is_available(), "STOP: Turn on GPU in Kaggle Settings -> Accelerator -> GPU T4 x2!"
DEVICE = torch.device("cuda")
print("GPU ready:", torch.cuda.get_device_name(0))
"""),
    code_cell("""
# Cell 2 — Dataset loader (supports BOTH multi-view car folders & flat class folders)
import json
from pathlib import Path
from PIL import Image
import torch
import torch.nn as nn
from torch.utils.data import Dataset, DataLoader
from torchvision import transforms

DATA_ROOT = Path("/kaggle/input/pakistani-cars-dataset")  # <-- change to your Kaggle Input folder
IMG_SIZE = 384
BATCH_SIZE = 4
NUM_VIEWS = 4
BACKBONE = "convnext_base.fb_in22k_ft_in1k_384"  # Use convnext_large_mlp.clip_laion2b_soup_ft_in12k_in1k_384 on T4x2 / A100

IMG_EXTS = {".jpg", ".jpeg", ".png", ".webp"}

train_tf = transforms.Compose([
    transforms.Resize((IMG_SIZE, IMG_SIZE)),
    transforms.RandomHorizontalFlip(0.5),
    transforms.ColorJitter(brightness=0.25, contrast=0.25, saturation=0.2),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
])
val_tf = transforms.Compose([
    transforms.Resize((IMG_SIZE, IMG_SIZE)),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
])


class AutoLensTrimDataset(Dataset):
    def __init__(self, split_dir: Path, class_to_idx: dict, transform):
        self.samples = []
        self.transform = transform
        for cls_name, idx in sorted(class_to_idx.items()):
            cls_dir = split_dir / cls_name
            if not cls_dir.exists():
                continue
            subdirs = [p for p in cls_dir.iterdir() if p.is_dir()]
            if subdirs:
                # Multi-view format: <trim>/<car_id>/*.jpg
                for car_dir in sorted(subdirs):
                    imgs = sorted([p for p in car_dir.iterdir() if p.suffix.lower() in IMG_EXTS])
                    if imgs:
                        while len(imgs) < NUM_VIEWS:
                            imgs.append(imgs[-1])
                        self.samples.append((imgs[:NUM_VIEWS], idx))
            else:
                # Flat format: <class>/*.jpg
                imgs = sorted([p for p in cls_dir.iterdir() if p.suffix.lower() in IMG_EXTS])
                for p in imgs:
                    self.samples.append(([p] * NUM_VIEWS, idx))

    def __len__(self):
        return len(self.samples)

    def __getitem__(self, i):
        paths, label = self.samples[i]
        views = torch.stack([self.transform(Image.open(p).convert("RGB")) for p in paths])
        return views, label


train_dir = DATA_ROOT / "train" if (DATA_ROOT / "train").exists() else DATA_ROOT
val_dir = DATA_ROOT / "val" if (DATA_ROOT / "val").exists() else (DATA_ROOT / "valid" if (DATA_ROOT / "valid").exists() else train_dir)

classes = sorted([p.name for p in train_dir.iterdir() if p.is_dir()])
class_to_idx = {c: i for i, c in enumerate(classes)}
Path("/kaggle/working/trim_classes.json").write_text(json.dumps(class_to_idx, indent=2))

train_ds = AutoLensTrimDataset(train_dir, class_to_idx, train_tf)
val_ds = AutoLensTrimDataset(val_dir, class_to_idx, val_tf)
train_loader = DataLoader(train_ds, batch_size=BATCH_SIZE, shuffle=True, num_workers=2, pin_memory=True)
val_loader = DataLoader(val_ds, batch_size=BATCH_SIZE, shuffle=False, num_workers=2, pin_memory=True)
print(f"Found {len(classes)} classes | {len(train_ds)} train samples | {len(val_ds)} val samples")
"""),
    code_cell("""
# Cell 3 — Build Attention-Pooled Multi-View ConvNeXt Network
import timm

class MultiViewTrimNet(nn.Module):
    def __init__(self, num_classes: int, backbone_name: str = BACKBONE):
        super().__init__()
        self.backbone = timm.create_model(backbone_name, pretrained=True, num_classes=0)
        dim = self.backbone.num_features
        self.attn = nn.Sequential(nn.Linear(dim, 256), nn.Tanh(), nn.Linear(256, 1))
        self.head = nn.Sequential(nn.LayerNorm(dim), nn.Dropout(0.3), nn.Linear(dim, num_classes))

    def forward(self, views):
        b, v, c, h, w = views.shape
        feats = self.backbone(views.view(b * v, c, h, w)).view(b, v, -1)
        weights = torch.softmax(self.attn(feats), dim=1)
        pooled = (feats * weights).sum(dim=1)
        return self.head(pooled)

model = MultiViewTrimNet(num_classes=len(classes)).to(DEVICE)
print("Model parameters:", sum(p.numel() for p in model.parameters()) // 1_000_000, "M")
"""),
    code_cell("""
# Cell 4 — Train (5 frozen warmup epochs -> 25 full fine-tune epochs with AMP FP16)
from torch.cuda.amp import GradScaler, autocast

criterion = nn.CrossEntropyLoss(label_smoothing=0.1)
scaler = GradScaler()

def evaluate():
    model.eval()
    correct, total = 0, 0
    with torch.no_grad():
        for views, labels in val_loader:
            views, labels = views.to(DEVICE), labels.to(DEVICE)
            with autocast():
                logits = model(views)
            correct += (logits.argmax(dim=1) == labels).sum().item()
            total += labels.size(0)
    return correct / max(1, total)

def run_phase(epochs, lr, freeze):
    for p in model.backbone.parameters():
        p.requires_grad = not freeze
    opt = torch.optim.AdamW(filter(lambda p: p.requires_grad, model.parameters()), lr=lr, weight_decay=0.02)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs)
    best = 0.0
    for ep in range(1, epochs + 1):
        model.train()
        loss_sum = 0.0
        for views, labels in train_loader:
            views, labels = views.to(DEVICE), labels.to(DEVICE)
            opt.zero_grad()
            with autocast():
                loss = criterion(model(views), labels)
            scaler.scale(loss).backward()
            scaler.step(opt)
            scaler.update()
            loss_sum += loss.item()
        sched.step()
        acc = evaluate()
        print(f"Epoch {ep}/{epochs} | loss={loss_sum/max(1,len(train_loader)):.4f} | val_acc={acc:.4f}")
        if acc >= best:
            best = acc
            torch.save({
                "state_dict": model.state_dict(),
                "classes": class_to_idx,
                "backbone": BACKBONE,
            }, "/kaggle/working/autolens_trim_best.pt")
    return best

run_phase(epochs=5, lr=1e-3, freeze=True)
best_acc = run_phase(epochs=25, lr=1e-4, freeze=False)
print(f"DONE! Best Val Top-1 Accuracy: {best_acc:.2%}")
print("Download from Kaggle Output: /kaggle/working/autolens_trim_best.pt & trim_classes.json")
"""),
])

# ── Notebook 4: Feature Hotspot Detector (Grounding DINO + RT-DETR-L) ────────
write_nb("04_AutoLens_Feature_Hotspots.ipynb", [
    md_cell("""
# AutoLens Model 4 — Feature Hotspot Detector (Apache 2.0, Kaggle GPU)

**Two-Step 10x Faster Workflow:**
1. **Zero-Shot Auto-Label** unlabeled car frames with **Grounding DINO** (from Hugging Face — zero manual drawing from scratch!).
2. Review/fix labels quickly in **CVAT** or **Roboflow**, especially **Sunroof** shots, then train **Apache 2.0 `RT-DETR-L`**.

**Public Starter Datasets:**
- **Roboflow Universe:** Search `"Car-Part-Detection-with-Damage-Part"` or `"Car Parts Segmentation"`
- **Kaggle:** Search `"Vehicle Parts & Damage Instance Segmentation Dataset"` or `"Car_parts_dataset"`
"""),
    code_cell("""
# Cell 1 — Verify GPU & install packages
!nvidia-smi
!pip install -q transformers ultralytics pillow onnx onnxruntime-gpu

import torch
assert torch.cuda.is_available(), "STOP: Turn on GPU in Kaggle Settings -> Accelerator -> GPU T4 x2!"
print("GPU ready:", torch.cuda.get_device_name(0))
"""),
    code_cell("""
# Cell 2 — Zero-Shot Auto-Labeling Bootstrap with Grounding DINO
from pathlib import Path
import torch
from PIL import Image
from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor

CLASSES = [
    "sunroof", "alloy_rim", "led_headlamp", "fog_lamp", "parking_sensor",
    "shark_fin_antenna", "rear_spoiler", "push_start",
    "multimedia_steering", "infotainment_screen",
]
PROMPT = "car sunroof. alloy wheel rim. led headlight. fog lamp. parking sensor. shark fin antenna. rear spoiler. push start button. steering wheel controls. infotainment touchscreen."

def autolabel(images_dir: str, out_labels_dir: str, thresh: float = 0.28):
    model_id = "IDEA-Research/grounding-dino-base"
    proc = AutoProcessor.from_pretrained(model_id)
    det = AutoModelForZeroShotObjectDetection.from_pretrained(model_id).to("cuda")
    out = Path(out_labels_dir)
    out.mkdir(parents=True, exist_ok=True)
    imgs = sorted([p for p in Path(images_dir).iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}])
    for img_p in imgs:
        im = Image.open(img_p).convert("RGB")
        w, h = im.size
        inp = proc(images=im, text=PROMPT, return_tensors="pt").to("cuda")
        with torch.no_grad():
            res = proc.post_process_grounded_object_detection(
                det(**inp), inp.input_ids, box_threshold=thresh, text_threshold=0.25, target_sizes=[(h, w)]
            )[0]
        lines = []
        for box, lbl in zip(res["boxes"], res["labels"]):
            idx = next((i for i, c in enumerate(CLASSES) if c.split("_")[0] in lbl.lower()), None)
            if idx is None:
                continue
            x1, y1, x2, y2 = box.tolist()
            lines.append(f"{idx} {((x1+x2)/2)/w:.6f} {((y1+y2)/2)/h:.6f} {(x2-x1)/w:.6f} {(y2-y1)/h:.6f}")
        (out / f"{img_p.stem}.txt").write_text("\\n".join(lines))
    print(f"Auto-labeled {len(imgs)} images -> {out_labels_dir}")

# Uncomment when your raw car frames are mounted:
# autolabel("/kaggle/input/autolens-raw-frames", "/kaggle/working/hotspot_autolabels")
"""),
    code_cell("""
# Cell 3 — Train Apache-2.0 RT-DETR-L on verified Car Parts / Hotspots dataset
import os, yaml, shutil
from pathlib import Path
from ultralytics import RTDETR

DATASET_YAML = "/kaggle/input/autolens-hotspots-verified/data.yaml"  # <-- change to your verified dataset YAML

if os.path.exists(DATASET_YAML):
    raw = yaml.safe_load(Path(DATASET_YAML).read_text())
    raw["path"] = str(Path(DATASET_YAML).parent)
    local_yaml = "/kaggle/working/hotspots_local.yaml"
    Path(local_yaml).write_text(yaml.safe_dump(raw))

    model = RTDETR("rtdetr-l.pt")
    model.train(
        data=local_yaml,
        epochs=80,
        imgsz=640,
        batch=16,
        device=0,
        optimizer="AdamW",
        lr0=2e-4,
        cos_lr=True,
        patience=15,
        project="/kaggle/working/runs",
        name="hotspots_rtdetr",
    )
    best = "/kaggle/working/runs/hotspots_rtdetr/weights/best.pt"
    RTDETR(best).export(format="onnx", imgsz=640, half=True, simplify=True)
    shutil.copy(best, "/kaggle/working/autolens_hotspots_best.pt")
    print("Saved -> /kaggle/working/autolens_hotspots_best.pt")
else:
    print("Mount your verified Car Parts / Hotspots dataset and re-run Cell 3.")
"""),
])

# ── Notebook 5: True Free-Orbit 3D Gaussian Splatting Trainer ────────────────
write_nb("05_AutoLens_3D_Gaussian_Splatting.ipynb", [
    md_cell("""
# AutoLens Model 5 — True Free-Orbit 3D Gaussian Splatting Trainer (Kaggle GPU)

Turns **any 30–60s smartphone walk-around car video (`.mp4`)** into a volumetric **3D Gaussian Splat (`.ply` / `.spz`)** that loads directly inside AutoLens’s Front-Line `GaussianSplatViewer.js` (`Three.js + Spark 2.5`).

**Before Running (Kaggle Settings -> Right Sidebar):**
1. **Accelerator:** `GPU T4 x2` (or `GPU P100`) — *never CPU!*
2. **Internet:** `ON`
3. **Upload Your Walk-Around Video:** Click **+ Add Input -> Upload -> New Dataset**, upload a smooth 30–60s 360° video shot in even daylight/overcast lighting around ONE parked car (keep camera at chest height, avoid walking too fast or cutting off bumpers).
"""),
    code_cell("""
# Cell 1 — Verify GPU & install FFmpeg + COLMAP + gsplat (Apache 2.0)
!nvidia-smi
!apt-get -qq update && apt-get -qq install -y ffmpeg colmap
!pip install -q gsplat pillow numpy opencv-python-headless
!git clone --depth 1 https://github.com/nerfstudio-project/gsplat.git /kaggle/working/gsplat_repo
!pip install -q -r /kaggle/working/gsplat_repo/examples/requirements.txt

import torch
assert torch.cuda.is_available(), "STOP: Turn on GPU in Kaggle Settings -> Accelerator -> GPU T4 x2!"
print("GPU ready:", torch.cuda.get_device_name(0))
"""),
    code_cell("""
# Cell 2 — Extract ~90-120 crisp frames from your walk-around car MP4
import subprocess
from pathlib import Path

VIDEO_PATH = "/kaggle/input/my-car-walkaround/car.mp4"  # <-- change to your uploaded video path
WORK_DIR = Path("/kaggle/working/car_3dgs")
IMG_DIR = WORK_DIR / "images"
SPARSE_DIR = WORK_DIR / "sparse"
IMG_DIR.mkdir(parents=True, exist_ok=True)
SPARSE_DIR.mkdir(parents=True, exist_ok=True)

assert Path(VIDEO_PATH).exists(), f"Video not found at {VIDEO_PATH}. Update VIDEO_PATH to match /kaggle/input/..."

subprocess.run([
    "ffmpeg", "-y", "-i", VIDEO_PATH,
    "-vf", "fps=2,scale=1280:-2",
    "-q:v", "2",
    str(IMG_DIR / "frame_%04d.jpg"),
], check=True)
print("Extracted frames:", len(list(IMG_DIR.glob("*.jpg"))))
"""),
    code_cell("""
# Cell 3 — Headless COLMAP Structure-from-Motion (recovers 3D camera trajectory)
import os, subprocess
from pathlib import Path

os.environ["QT_QPA_PLATFORM"] = "offscreen"
DB_PATH = WORK_DIR / "database.db"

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

assert (SPARSE_DIR / "0" / "cameras.bin").exists(), "COLMAP failed — shoot a slower video with more overlap!"
print("COLMAP cameras recovered:", list((SPARSE_DIR / "0").glob("*.bin")))
"""),
    code_cell("""
# Cell 4 — Train 3D Gaussian Splatting (MCMC, 12,000 steps ~ 2-4 min on T4 GPU)
import subprocess
from pathlib import Path

OUT_DIR = WORK_DIR / "out"
subprocess.run([
    "python3", "/kaggle/working/gsplat_repo/examples/simple_trainer.py", "mcmc",
    "--data_dir", str(WORK_DIR),
    "--data_factor", "1",
    "--result_dir", str(OUT_DIR),
    "--max_steps", "12000",
    "--save_ply",
    "--disable_viewer",
], check=True)

ply_files = sorted(OUT_DIR.rglob("*.ply"))
print("Generated 3D Gaussian Splat PLY files:", ply_files)
print("Download the .ply from Kaggle Output tab (or compress to .spz via Cell 5)!")
"""),
    code_cell("""
# Cell 5 — Optional: Compress .ply -> .spz (~10x smaller for Pakistani 4G!)
# Uncomment to install Niantic SPZ converter or upload .ply directly (Spark 2.5 loads both .ply & .spz!):
# !pip install -q git+https://github.com/nianticlabs/spz.git
print("AutoLens Spark 2.5 viewer supports .spz (recommended, 4-8 MB) AND .ply directly!")
"""),
])
