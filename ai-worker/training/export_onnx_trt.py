"""
Export trained AutoLens PyTorch checkpoints to ONNX Runtime / TensorRT FP16
for 3x-5x faster inference on NVIDIA L4 / A10G serverless GPUs.
"""
import argparse


def main():
    parser = argparse.ArgumentParser(description="Export model weights to ONNX / TensorRT FP16")
    parser.add_argument("--weights", required=True, help="Path to .pt checkpoint")
    parser.add_argument("--format", choices=["onnx", "engine"], default="onnx")
    parser.add_argument("--imgsz", type=int, default=1024)
    parser.add_argument("--half", action="store_true")
    args = parser.parse_args()

    from ultralytics import YOLO

    model = YOLO(args.weights)
    exported = model.export(format=args.format, imgsz=args.imgsz, half=args.half, simplify=True)
    print(f"Exported artifact: {exported}")


if __name__ == "__main__":
    main()
