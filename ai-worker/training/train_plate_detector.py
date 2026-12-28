"""
Training Template 1: Pakistani 4-Corner License Plate Keypoint Detector
Recommended Base: Apache-2.0 RT-DETR-R18 + Corner Head (or optional YOLO11s-pose)

Dataset Target: 3,000-4,000 labeled images (ICT, Punjab, Sindh Ajrak, KP, Balochistan,
"Applied For", steep 45-70° walk-around angles, glare & dusty plates).
Export format: COCO Keypoints or YOLO Pose (4 corners: tl, tr, br, bl).
Hardware: 1x RTX 4090 (~2-3 hours, ~$1.50 on RunPod).
Acceptance Gate: mAP@50 >= 97%, corner error < 4px, front/rear FN < 1%.
"""
import argparse


def main():
    parser = argparse.ArgumentParser(description="Train AutoLens PK License Plate 4-corner detector")
    parser.add_argument("--data-yaml", required=True, help="Path to dataset.yaml")
    parser.add_argument("--base-model", default="yolo11s-pose.pt", help="Base checkpoint (or RT-DETR config)")
    parser.add_argument("--epochs", type=int, default=100)
    parser.add_argument("--imgsz", type=int, default=960)
    parser.add_argument("--batch", type=int, default=32)
    parser.add_argument("--out-dir", default="runs/pk_plate_pose")
    args = parser.parse_args()

    from ultralytics import YOLO

    model = YOLO(args.base_model)
    model.train(
        data=args.data_yaml,
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        optimizer="AdamW",
        lr0=1e-3,
        degrees=18.0,
        perspective=0.0012,
        shear=12.0,
        fliplr=0.5,
        mosaic=0.7,
        project=args.out_dir,
        name="exp_pk_plates",
    )
    print("Training complete. Export best.pt with training/export_onnx_trt.py")


if __name__ == "__main__":
    main()
