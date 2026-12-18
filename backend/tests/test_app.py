import io
import unittest

import numpy as np
from PIL import Image

from backend.app import app, fit_full_hd, prepare_for_processing, restore_image


class RestoreTests(unittest.TestCase):
    def test_output_is_full_hd_and_keeps_source_inside_frame(self):
        source = np.full((100, 200, 3), (180, 90, 30), dtype=np.uint8)

        result = fit_full_hd(source)

        self.assertEqual(result.shape, (1080, 1920, 3))
        self.assertTrue(np.all(result[0, 0] == 24))
        self.assertTrue(np.all(result[60, 0] == (180, 90, 30)))

    def test_marked_area_is_inpainted(self):
        source = np.full((80, 120, 3), 120, dtype=np.uint8)
        source[30:50, 45:75] = 0
        mask = np.zeros((80, 120), dtype=np.uint8)
        mask[30:50, 45:75] = 255

        result = restore_image(source, mask)

        self.assertGreater(float(result[40, 60].mean()), 100)

    def test_large_source_and_mask_are_resized_together(self):
        source = np.zeros((2160, 3840, 3), dtype=np.uint8)
        mask = np.zeros((2160, 3840), dtype=np.uint8)
        mask[100:200, 300:400] = 255

        resized, resized_mask = prepare_for_processing(source, mask)

        self.assertEqual(resized.shape[:2], (1080, 1920))
        self.assertEqual(resized_mask.shape, (1080, 1920))
        self.assertEqual(int(resized_mask[75:100, 150:200].max()), 255)

    def test_restore_endpoint_returns_jpeg_with_original_base_name(self):
        buffer = io.BytesIO()
        Image.new("RGB", (200, 100), color=(100, 120, 140)).save(buffer, format="PNG")
        buffer.seek(0)

        with app.test_client() as client:
            response = client.post(
                "/api/restore",
                data={"image": (buffer, "holiday.photo.png")},
                content_type="multipart/form-data",
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.mimetype, "image/jpeg")
        self.assertIn('filename=holiday.photo.jpg', response.headers["Content-Disposition"])
        with Image.open(io.BytesIO(response.data)) as output:
            self.assertEqual(output.size, (1920, 1080))
            self.assertEqual(output.format, "JPEG")


if __name__ == "__main__":
    unittest.main()
