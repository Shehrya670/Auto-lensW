"""
Training Template 2: Two-Stage Exterior Defect Segmentation
Classes (matching AutoLens DB schema): dent, scratch, scuff, cracked_lens, panel_gap

Stage 1 (Pre-training): CarDD (~4k) + VehiDE (~13.9k) public car damage masks.
Stage 2 (Fine-tuning):  2,000-3,000 Pakistani showroom/sunlight frames with
                        >= 35% clean glossy panels (hard negatives!) so reflections
                        and tube lights are never flagged as dents.

Resolution MUST be 1024x1024 to preserve hairline scratches.
Hardware: 1x A100 80GB or L40S (~6-10 hrs, ~$12-20).
Acceptance Gate: Mask mAP@50 >= 80%, clean-panel FP < 8% after multi-view voting.
"""
import argparse


def main():
    parser = argparse.ArgumentParser(description="Train AutoLens Exterior Defect Segmenter")
    parser.add_argument("--stage", choices=["1", "2"], required=True)
    parser.add_argument("--data-yaml", required=True)
    parser.add_argument("--weights", default="yolo11m-seg.pt")
    parser.add_argument("--epochs", type=int, default=100)
    parser.add_argument("--imgsz", type=int, default=1024)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--out-dir", default="runs/defect_seg")
    args = parser.parse_args()

    from ultralytics import YOLO

    lr0 = 1e-3 if args.stage == "1" else 3e-4
    model = YOLO(args.weights)
    model.train(
        data=args.data_yaml,
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        optimizer="AdamW",
        lr0=lr0,
        cos_lr=True,
        copy_paste=0.25 if args.stage == "1" else 0.1,
        hsv_v=0.35,
        project=args.out_dir,
        name=f"stage_{args.stage}",
    )
    print(f"Stage {args.stage} complete. Promote best.pt into Stage 2 or export to TensorRT.")


if __name__ == "__main__":
    main()
