import cv2
import numpy as np

from backend.pipeline import (
    analyze_bgr_frame,
    apply_luminance_mask,
    classify_ripeness_prototype,
    compute_chrominance_mse,
    convert_bgr_to_ycbcr,
    simulate_lossy_jpeg,
)


def preprocess_tomato(image_path: str, target_height: int = 360):
    """Load an image, downscale without upscaling, and split into Y, Cb, Cr channels."""
    img = cv2.imread(image_path)
    if img is None:
        raise FileNotFoundError(f"Gambar tidak ditemukan di: {image_path}")

    h, w, _ = img.shape
    if h > target_height:
        target_width = int(target_height * (w / h))
        downscaled_img = cv2.resize(img, (target_width, target_height), interpolation=cv2.INTER_AREA)
    else:
        downscaled_img = img.copy()

    y_channel, cb_channel, cr_channel = convert_bgr_to_ycbcr(downscaled_img)
    return downscaled_img, y_channel, cb_channel, cr_channel


def apply_luminance_masking(
    downscaled_img,
    y_channel,
    cb_channel,
    cr_channel,
    low_thresh: int = 35,
    high_thresh: int = 220,
):
    """Filter shadow and glare pixels using luminance bounds and extract valid chrominance."""
    valid_mask, masked_preview, _, _ = apply_luminance_mask(
        downscaled_img, y_channel, low_thresh=low_thresh, high_thresh=high_thresh
    )
    return valid_mask, cb_channel[valid_mask], cr_channel[valid_mask], masked_preview


def simulate_lossy_and_calculate_mse(
    downscaled_img,
    orig_cb,
    orig_cr,
    valid_mask,
    lossy_quality: int = 20,
):
    """Simulate JPEG compression in memory and compute Cb/Cr MSE on valid pixels."""
    lossy_img, _ = simulate_lossy_jpeg(downscaled_img, lossy_quality)
    _, lossy_cb, lossy_cr = convert_bgr_to_ycbcr(lossy_img)
    mse_cb, mse_cr, total_chroma_mse = compute_chrominance_mse(
        orig_cb, orig_cr, lossy_cb, lossy_cr, valid_mask
    )
    return lossy_img, mse_cb or 0.0, mse_cr or 0.0, total_chroma_mse or 0.0


def classify_ripeness_and_shelflife(mean_cr: float, mean_cb: float):
    """Return prototype ripeness class and uncalibrated shelf-life days."""
    info = classify_ripeness_prototype(mean_cr, mean_cb)
    return info["status"], info["shelf_life"]["estimated_days"] or 0


def run_full_pipeline(image_path: str, target_height: int = 360, lossy_quality: int = 20):
    """Run the two-stage pipeline from CLI and return summary dict plus previews."""
    img = cv2.imread(image_path)
    if img is None:
        raise FileNotFoundError(f"Gambar tidak ditemukan di: {image_path}")

    preset = "360p" if target_height == 360 else "720p" if target_height == 720 else "1080p" if target_height == 1080 else "original"
    payload, artifacts = analyze_bgr_frame(
        img,
        resolution_preset=preset,
        lossy_quality=lossy_quality,
    )
    m = payload["metrics"]
    s1 = payload["stage1"]
    result = {
        "resolusi": f"{s1['output_width']}x{s1['output_height']}",
        "kualitas_kompresi_lossy": f"{lossy_quality}%",
        "mean_cb": m["mean_cb"],
        "mean_cr": m["mean_cr"],
        "mse_cb": m["mse_cb"],
        "mse_cr": m["mse_cr"],
        "total_degradasi_mse": m["total_chroma_mse"],
        "status_kematangan": payload["classification"]["status"],
        "estimasi_shelf_life_hari_prototipe": payload["classification"]["shelf_life"]["estimated_days"],
        "latency_ms": m["latency_ms"]["total"],
    }
    return result, artifacts.masked_bgr, artifacts.comparison_bgr


if __name__ == "__main__":
    sample_file = "sampel-tomat.jpg"
    try:
        hasil, _, _ = run_full_pipeline(sample_file, target_height=360, lossy_quality=20)
        print("HASIL ANALISIS PIPELINE TOMAT")
        for key, val in hasil.items():
            print(f"{key}: {val}")
    except Exception as exc:
        print(f"Error: {exc}")
