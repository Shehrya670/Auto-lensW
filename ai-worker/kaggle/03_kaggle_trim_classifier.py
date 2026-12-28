# ==============================================================================
# KAGGLE NOTEBOOK — AutoLens Model 3: Multi-View PKDM & JDM Trim Classifier
# ==============================================================================
# 100% Apache 2.0 Commercial Stack:
#   Backbone: ConvNeXt-Large (timm: convnext_large_mlp.clip_laion2b_soup_ft_in12k_in1k_384)
#   Fusion:   Attention pooling over 4 canonical views per vehicle:
#               front_3_4.jpg, rear_3_4.jpg, alloy_wheel.jpg, dashboard.jpg
#
# Kaggle Settings:
#   - Accelerator: GPU T4 x2 (or P100)
#   - Internet: ON
#   - Dataset folder layout:
#       /kaggle/input/autolens-trims/
#         train/<trim_class>/<car_id>/{front.jpg, rear.jpg, wheel.jpg, dash.jpg}
#         val/<trim_class>/<car_id>/{front.jpg, rear.jpg, wheel.jpg, dash.jpg}
# ==============================================================================

# ── CELL 1: Install & Verify GPU ─────────────────────────────────────────────
# !nvidia-smi
# !pip install -q timm albumentations scikit-learn

import json
import os
from pathlib import Path

import numpy as np
import timm
import torch
import torch.nn as nn
from PIL import Image
from torch.cuda.amp import GradScaler, autocast
from torch.utils.data import DataLoader, Dataset
from torchvision import transforms

assert torch.cuda.is_available(), "Enable GPU in Kaggle Settings -> Accelerator -> GPU T4 x2!"
DEVICE = torch.device("cuda")
print("Using GPU:", torch.cuda.get_device_name(0))

# ── CELL 2: Multi-View Dataset Loader ────────────────────────────────────────
DATA_ROOT = Path("/kaggle/input/autolens-trims")  # <-- change to your Kaggle dataset path
IMG_SIZE = 384
BATCH_SIZE = 4        # 4 cars * 4 views = 16 images per step (fits comfortably in 16GB T4)
BACKBONE = "convnext_large_mlp.clip_laion2b_soup_ft_in12k_in1k_384"

train_tf = transforms.Compose([
    transforms.Resize((IMG_SIZE, IMG_SIZE)),
    transforms.RandomHorizontalFlip(p=0.5),
    transforms.ColorJitter(brightness=0.25, contrast=0.25, saturation=0.2),
    transforms.ToTensor(),
    transforms.Normalize([0.48145466, 0.4578275, 0.40821073], [0.26862954, 0.26130258, 0.27577711]),
])

val_tf = transforms.Compose([
    transforms.Resize((IMG_SIZE, IMG_SIZE)),
    transforms.ToTensor(),
    transforms.Normalize([0.48145466, 0.4578275, 0.40821073], [0.26862954, 0.26130258, 0.27577711]),
])


class MultiViewCarDataset(Dataset):
    def __init__(self, split_dir: Path, class_to_idx: dict, transform):
        self.samples = []
        self.transform = transform
        for cls_name, idx in sorted(class_to_idx.items()):
            cls_dir = split_dir / cls_name
            if not cls_dir.exists():
                continue
            for car_dir in sorted(cls_dir.iterdir()):
                if not car_dir.is_dir():
                    continue
                imgs = sorted([p for p in car_dir.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}])
                if imgs:
                    # Pad/repeat up to 4 canonical views if a car only has 2-3 photos
                    while len(imgs) < 4:
                        imgs.append(imgs[-1])
                    self.samples.append((imgs[:4], idx))

    def __len__(self):
        return len(self.samples)

    def __getitem__(self, i):
        img_paths, label = self.samples[i]
        views = torch.stack([self.transform(Image.open(p).convert("RGB")) for p in img_paths])
        return views, label


# ── CELL 3: Attention-Pooled Multi-View ConvNeXt-Large Model ─────────────────
class MultiViewTrimNet(nn.Module):
    def __init__(self, num_classes: int, backbone_name: str = BACKBONE):
        super().__init__()
        self.backbone = timm.create_model(backbone_name, pretrained=True, num_classes=0)
        dim = self.backbone.num_features
        self.attn = nn.Sequential(nn.Linear(dim, 256), nn.Tanh(), nn.Linear(256, 1))
        self.head = nn.Sequential(nn.LayerNorm(dim), nn.Dropout(0.3), nn.Linear(dim, num_classes))

    def forward(self, views):
        # views: [B, V=4, C, H, W]
        b, v, c, h, w = views.shape
        feats = self.backbone(views.view(b * v, c, h, w)).view(b, v, -1)
        weights = torch.softmax(self.attn(feats), dim=1)
        pooled = (feats * weights).sum(dim=1)
        return self.head(pooled)


# ── CELL 4: Two-Phase Training (Warmup Frozen Backbone -> Full Fine-Tune) ────
classes = sorted([p.name for p in (DATA_ROOT / "train").iterdir() if p.is_dir()])
class_to_idx = {c: i for i, c in enumerate(classes)}
with open("/kaggle/working/trim_classes.json", "w") as f:
    json.dump(class_to_idx, f, indent=2)

train_ds = MultiViewCarDataset(DATA_ROOT / "train", class_to_idx, train_tf)
val_ds = MultiViewCarDataset(DATA_ROOT / "val", class_to_idx, val_tf)
train_loader = DataLoader(train_ds, batch_size=BATCH_SIZE, shuffle=True, num_workers=2, pin_memory=True)
val_loader = DataLoader(val_ds, batch_size=BATCH_SIZE, shuffle=False, num_workers=2, pin_memory=True)
print(f"Loaded {len(train_ds)} train cars, {len(val_ds)} val cars across {len(classes)} trims")

model = MultiViewTrimNet(num_classes=len(classes)).to(DEVICE)
criterion = nn.CrossEntropyLoss(label_smoothing=0.1)
scaler = GradScaler()


def run_eval():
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


def train_phase(epochs: int, lr: float, freeze_backbone: bool):
    for p in model.backbone.parameters():
        p.requires_grad = not freeze_backbone
    optimizer = torch.optim.AdamW(filter(lambda p: p.requires_grad, model.parameters()), lr=lr, weight_decay=0.02)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs)
    best_acc = 0.0

    for ep in range(1, epochs + 1):
        model.train()
        loss_sum = 0.0
        for views, labels in train_loader:
            views, labels = views.to(DEVICE), labels.to(DEVICE)
            optimizer.zero_grad()
            with autocast():
                loss = criterion(model(views), labels)
            scaler.scale(loss).backward()
            scaler.step(optimizer)
            scaler.update()
            loss_sum += loss.item()
        scheduler.step()
        acc = run_eval()
        print(f"Epoch {ep}/{epochs} | loss={loss_sum/max(1,len(train_loader)):.4f} | val_acc={acc:.4f}")
        if acc >= best_acc:
            best_acc = acc
            torch.save({"state_dict": model.state_dict(), "classes": class_to_idx, "backbone": BACKBONE},
                       "/kaggle/working/autolens_trim_best.pt")
    return best_acc


print("Phase A: Frozen backbone warmup (5 epochs)...")
train_phase(epochs=5, lr=1e-3, freeze_backbone=True)
print("Phase B: Full fine-tune (25 epochs)...")
best_val_acc = train_phase(epochs=25, lr=1e-4, freeze_backbone=False)
print(f"Done! Best Val Top-1 Trim Accuracy: {best_val_acc:.2%} -> /kaggle/working/autolens_trim_best.pt")
