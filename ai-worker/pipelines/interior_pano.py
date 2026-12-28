"""
Interior 360° Cabin Equirectangular Panorama Stitcher (OpenCV Stitcher API).
"""
from typing import List, Optional, Tuple

import numpy as np

try:
    import cv2
except ImportError:
    cv2 = None


def stitch_interior_panorama(frames_bgr: List[np.ndarray]) -> Tuple[Optional[np.ndarray], str]:
    """Stitches overlapping driver-seat cabin frames into a 360° interior panorama."""
    if cv2 is None:
        return None, "opencv_unavailable"
    if len(frames_bgr) < 2:
        return (frames_bgr[0] if frames_bgr else None), "single_frame_passthrough"

    stitcher = cv2.Stitcher_create(cv2.Stitcher_PANORAMA)
    status, pano = stitcher.stitch(frames_bgr)
    if status != cv2.Stitcher_OK:
        return None, f"stitch_failed_code_{status}"
    return pano, "stitched_ok"
