"""
Training Template 4: Feature Hotspot Detector (Zero-Shot Grounding DINO Bootstrap -> RT-DETR-L)
Classes: sunroof, alloy_rim, led_headlamp, fog_lamp, parking_sensor,
         shark_fin_antenna, rear_spoiler, push_start, multimedia_steering, infotainment_screen
"""
import argparse

HOTSPOT_PROMPTS = [
    "car sunroof",
    "alloy wheel rim",
    "led headlight",
    "fog lamp",
    "parking sensor",
    "shark fin antenna",
    "rear spoiler",
    "push start button",
    "steering wheel controls",
    "car infotainment touchscreen",
]


def main():
    parser = argparse.ArgumentParser(description="Bootstrap and train AutoLens Feature Hotspot detector")
    parser.add_argument("--mode", choices=["autolabel", "train"], required=True)
    parser.add_argument("--images-dir", default="data/unlabeled_frames")
    parser.add_argument("--data-yaml", default="data/hotspots.yaml")
    args = parser.parse_args()

    if args.mode == "autolabel":
        print(f"Run Grounding DINO / Florence-2 over {args.images_dir} with prompts: {HOTSPOT_PROMPTS}")
        print("Import predicted boxes into CVAT for rapid human verification before training.")
    else:
        print(f"Train Apache-2.0 RT-DETR-L (640x640, 80 epochs, lr=2e-4) using {args.data_yaml}.")


if __name__ == "__main__":
    main()
