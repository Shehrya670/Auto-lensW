"""
Training Template 3: Multi-View PKDM & JDM Sub-Variant Trim Classifier (Apache 2.0)
Backbone: ConvNeXt-Large (timm: convnext_large_mlp.clip_laion2b_soup_ft_in12k_in1k_384)
          + Attention Pooling over 4 canonical views:
            [front_3_4, rear_3_4, alloy_wheel, cabin_dashboard]

Dataset Target: Top 25 Pakistani models (~65 sub-variants), 150-250 verified cars/trim.
Hardware: 1x A100 80GB (~8-12 hrs, ~$15-20).
Acceptance Gate: Top-1 sub-variant accuracy >= 93%.
"""
import argparse


def build_multiview_model(num_classes: int, backbone_name: str = "convnext_large_mlp.clip_laion2b_soup_ft_in12k_in1k_384"):
    import timm
    import torch
    import torch.nn as nn

    class MultiViewTrimNet(nn.Module):
        def __init__(self):
            super().__init__()
            self.backbone = timm.create_model(backbone_name, pretrained=True, num_classes=0)
            feat_dim = self.backbone.num_features
            self.attn = nn.Sequential(
                nn.Linear(feat_dim, 256),
                nn.Tanh(),
                nn.Linear(256, 1),
            )
            self.head = nn.Sequential(
                nn.LayerNorm(feat_dim),
                nn.Dropout(0.3),
                nn.Linear(feat_dim, num_classes),
            )

        def forward(self, views: torch.Tensor) -> torch.Tensor:
            # views: [B, V, C, H, W] where V=4 canonical angles
            b, v, c, h, w = views.shape
            feats = self.backbone(views.view(b * v, c, h, w)).view(b, v, -1)
            weights = torch.softmax(self.attn(feats), dim=1)
            pooled = (feats * weights).sum(dim=1)
            return self.head(pooled)

    return MultiViewTrimNet()


def main():
    parser = argparse.ArgumentParser(description="Train AutoLens Multi-View Trim Classifier")
    parser.add_argument("--num-classes", type=int, default=65)
    parser.add_argument("--epochs-warmup", type=int, default=5)
    parser.add_argument("--epochs-finetune", type=int, default=30)
    parser.add_argument("--out", default="runs/trim_convnext_large.pt")
    args = parser.parse_args()

    print(
        f"Prepared MultiViewTrimNet ({args.num_classes} trims): "
        f"{args.epochs_warmup} frozen warmup + {args.epochs_finetune} fine-tune epochs -> {args.out}"
    )
    print("Wire your PyTorch DataLoader yielding (views[4,3,384,384], label) + CrossEntropyLoss(label_smoothing=0.1).")


if __name__ == "__main__":
    main()
