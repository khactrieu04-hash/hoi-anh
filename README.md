# Hồi Ảnh

Website phục chế ảnh gồm giao diện tĩnh và API Python. Mỗi ảnh được xử lý trong request, không có database, tài khoản hay kho lưu trữ ảnh. API trả về JPEG có tên gốc và kích thước 1920 × 1080.

## Chạy thử trên máy

Yêu cầu Python 3.11.

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
$env:ALLOWED_ORIGINS = "http://localhost:8000,http://127.0.0.1:8000"
python backend\app.py
```

Mở một cửa sổ PowerShell khác tại thư mục dự án và chạy:

```powershell
py -3.11 -m http.server 8000
```

Mở `http://localhost:8000`, nhập `http://localhost:5000` vào ô địa chỉ dịch vụ và lưu lại.

Chạy kiểm thử:

```powershell
python -m unittest discover -s backend\tests
```

## Triển khai miễn phí

GitHub Pages chỉ chạy phần giao diện tĩnh; Python API cần được host riêng. Cấu hình đi kèm dùng GitHub Pages cho giao diện và Render Free cho API. Gói miễn phí của Render có thể tự ngủ khi không hoạt động, nên request đầu tiên sau thời gian chờ có thể mất thêm thời gian.

1. Tạo GitHub repository, đưa các tệp này lên nhánh `main`.
2. Trong repository, vào **Settings → Pages → Build and deployment**, chọn **GitHub Actions**. Workflow `.github/workflows/deploy-pages.yml` sẽ triển khai giao diện.
3. Tạo Web Service trên Render từ cùng repository. Render có thể dùng cấu hình `render.yaml`; xác nhận plan là **Free**. Hoặc nhập:
   - Build command: `pip install -r backend/requirements.txt`
   - Start command: `gunicorn --chdir backend --workers 1 --threads 2 --timeout 120 app:app`
4. Chờ dịch vụ API sẵn sàng, sao chép URL dạng `https://hoi-anh-api.onrender.com`.
5. Mở website GitHub Pages, dán URL Render vào **Địa chỉ dịch vụ xử lý**, rồi bấm **Lưu địa chỉ**.

`ALLOWED_ORIGINS` trong `render.yaml` cho phép website GitHub Pages (`https://*.github.io`) và localhost. Nếu dùng tên miền riêng, thêm chính xác origin đó vào biến môi trường Render, phân cách bằng dấu phẩy.

## Phục chế và quyền riêng tư

- Có thể chọn nhiều ảnh; giao diện gửi tối đa hai ảnh đồng thời.
- Trước khi chạy, dùng cọ tô chữ/vết xước muốn xóa; vùng tô được xử lý bằng OpenCV inpainting. Nếu không tô vùng nào, chỉ áp dụng giảm nhiễu, tăng tương phản nhẹ và làm nét vừa phải.
- Ảnh được chuẩn hóa theo hướng EXIF, giữ trọn khung hình khi đổi sang 16:9 (thêm viền tối nếu cần, không cắt ảnh), rồi xuất JPEG 1920 × 1080.
- Ảnh không được lưu vào database hoặc thư mục lưu trữ. Nội dung chỉ tồn tại trong quá trình xử lý request và response; trình duyệt giữ ảnh cục bộ để xem trước và các kết quả đã tải cho đến khi đóng tab/xóa danh sách.
- Công cụ không tự colorize ảnh đen trắng hoặc tự phát hiện chữ/vết xước; người dùng đánh dấu vùng cần xóa để tránh can thiệp nhầm vào chi tiết khác. Đây là phục chế bằng xử lý ảnh cổ điển, không phải mô hình AI tạo chi tiết.
- Giới hạn upload là 20 MB/ảnh và 16 megapixel.
