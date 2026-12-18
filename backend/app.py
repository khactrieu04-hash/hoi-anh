import io
import os
import re
import warnings
from pathlib import Path

import cv2
import numpy as np
from flask import Flask, jsonify, request, send_file
from PIL import Image, ImageOps, UnidentifiedImageError
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.utils import secure_filename

Image.MAX_IMAGE_PIXELS = 16_000_000

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 26 * 1024 * 1024
app.config["MAX_FORM_MEMORY_SIZE"] = 27 * 1024 * 1024


def allowed_origin(origin: str) -> bool:
    allowed = os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:8000,http://127.0.0.1:8000",
    )
    for candidate in (value.strip() for value in allowed.split(",")):
        if candidate == origin:
            return True
        if candidate == "https://*.github.io" and re.fullmatch(
            r"https://[a-zA-Z0-9-]+\.github\.io", origin
        ):
            return True
    return False


@app.after_request
def add_cors_headers(response):
    origin = request.headers.get("Origin", "")
    if allowed_origin(origin):
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
        response.headers["Access-Control-Allow-Methods"] = "POST, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    return response


def load_rgb_image(data: bytes) -> np.ndarray:
    with warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(data)) as image:
            image = ImageOps.exif_transpose(image).convert("RGB")
            return np.asarray(image)


def load_mask(mask_file, image_size: tuple[int, int]) -> np.ndarray | None:
    if mask_file is None or not mask_file.filename:
        return None

    raw_mask = mask_file.read()
    decoded = cv2.imdecode(np.frombuffer(raw_mask, dtype=np.uint8), cv2.IMREAD_UNCHANGED)
    if decoded is None:
        raise ValueError("Không đọc được vùng đánh dấu.")

    if decoded.ndim == 3 and decoded.shape[2] == 4:
        mask = decoded[:, :, 3]
    else:
        mask = cv2.cvtColor(decoded, cv2.COLOR_BGR2GRAY) if decoded.ndim == 3 else decoded

    width, height = image_size
    if mask.shape[1] != width or mask.shape[0] != height:
        mask = cv2.resize(mask, (width, height), interpolation=cv2.INTER_NEAREST)
    return np.where(mask > 16, 255, 0).astype(np.uint8)


def restore_image(rgb: np.ndarray, mask: np.ndarray | None = None) -> np.ndarray:
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)

    if mask is not None and np.any(mask):
        bgr = cv2.inpaint(bgr, mask, 3, cv2.INPAINT_TELEA)

    # Apply restrained denoising and contrast enhancement without inventing image detail.
    bgr = cv2.bilateralFilter(bgr, 5, 24, 24)
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB)
    lightness, a_channel, b_channel = cv2.split(lab)
    lightness = cv2.createCLAHE(clipLimit=1.25, tileGridSize=(8, 8)).apply(lightness)
    bgr = cv2.cvtColor(cv2.merge((lightness, a_channel, b_channel)), cv2.COLOR_LAB2BGR)

    blurred = cv2.GaussianBlur(bgr, (0, 0), 1.1)
    bgr = cv2.addWeighted(bgr, 1.22, blurred, -0.22, 0)
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


def prepare_for_processing(
    rgb: np.ndarray, mask: np.ndarray | None
) -> tuple[np.ndarray, np.ndarray | None]:
    height, width = rgb.shape[:2]
    scale = min(1, 1920 / width, 1080 / height)
    if scale == 1:
        return rgb, mask

    size = (round(width * scale), round(height * scale))
    rgb = cv2.resize(rgb, size, interpolation=cv2.INTER_AREA)
    if mask is not None:
        mask = cv2.resize(mask, size, interpolation=cv2.INTER_NEAREST)
    return rgb, mask


def fit_full_hd(rgb: np.ndarray) -> np.ndarray:
    height, width = rgb.shape[:2]
    scale = min(1920 / width, 1080 / height)
    resized = cv2.resize(
        rgb,
        (max(1, round(width * scale)), max(1, round(height * scale))),
        interpolation=cv2.INTER_LANCZOS4 if scale > 1 else cv2.INTER_AREA,
    )
    output = np.full((1080, 1920, 3), 24, dtype=np.uint8)
    top = (1080 - resized.shape[0]) // 2
    left = (1920 - resized.shape[1]) // 2
    output[top : top + resized.shape[0], left : left + resized.shape[1]] = resized
    return output


@app.get("/health")
def health():
    return jsonify(status="ok")


@app.route("/api/restore", methods=["POST", "OPTIONS"])
def restore():
    if request.method == "OPTIONS":
        return "", 204

    image_file = request.files.get("image")
    if image_file is None or not image_file.filename:
        return jsonify(error="Chưa chọn ảnh để phục chế."), 400

    try:
        rgb = load_rgb_image(image_file.read())
        mask = load_mask(request.files.get("mask"), (rgb.shape[1], rgb.shape[0]))
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        return jsonify(error="Ảnh không hợp lệ hoặc vượt quá giới hạn kích thước."), 400
    except ValueError as exc:
        return jsonify(error=str(exc)), 400

    rgb, mask = prepare_for_processing(rgb, mask)
    restored = fit_full_hd(restore_image(rgb, mask))
    output = io.BytesIO()
    Image.fromarray(restored).save(output, format="JPEG", quality=94, optimize=True)
    output.seek(0)

    original_name = secure_filename(Path(image_file.filename).stem) or "restored-image"
    return send_file(
        output,
        mimetype="image/jpeg",
        as_attachment=True,
        download_name=f"{original_name}.jpg",
        max_age=0,
    )


@app.errorhandler(RequestEntityTooLarge)
def request_too_large(_error):
    return jsonify(error="Ảnh tối đa 20 MB; dữ liệu gửi kèm vùng tô tối đa 26 MB."), 413


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")))
