const apiInput = document.querySelector("#api-url");
const saveApiButton = document.querySelector("#save-api");
const fileInput = document.querySelector("#file-input");
const dropZone = document.querySelector("#drop-zone");
const imageList = document.querySelector("#image-list");
const queueHeader = document.querySelector("#queue-header");
const imageCount = document.querySelector("#image-count");
const clearAllButton = document.querySelector("#clear-all");
const restoreButton = document.querySelector("#restore-all");
const downloadAllButton = document.querySelector("#download-all");
const statusMessage = document.querySelector("#status");
const cardTemplate = document.querySelector("#image-card-template");

const entries = [];
const maxImagesPerRun = 2;
let isProcessing = false;

const DEFAULT_API_URL = "https://hoi-anh-api.onrender.com";

apiInput.value = localStorage.getItem("restoration-api-url") || DEFAULT_API_URL;

saveApiButton.addEventListener("click", () => {
  const value = apiInput.value.trim().replace(/\/+$/, "");
  if (value && !/^https?:\/\/.+/i.test(value)) {
    showStatus("Địa chỉ dịch vụ cần bắt đầu bằng https:// hoặc http://.", true);
    return;
  }
  if (!value) {
    localStorage.removeItem("restoration-api-url");
    apiInput.value = DEFAULT_API_URL;
    showStatus("Đã khôi phục địa chỉ dịch vụ mặc định.");
    return;
  }
  apiInput.value = value;
  localStorage.setItem("restoration-api-url", value);
  showStatus("Đã lưu địa chỉ dịch vụ trong trình duyệt.");
});

fileInput.addEventListener("change", (event) => {
  addFiles(event.target.files);
  fileInput.value = "";
});

for (const eventName of ["dragenter", "dragover"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add("dragging");
  });
}

for (const eventName of ["dragleave", "drop"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove("dragging");
  });
}

dropZone.addEventListener("drop", (event) => addFiles(event.dataTransfer.files));
clearAllButton.addEventListener("click", clearAll);
restoreButton.addEventListener("click", processImages);
downloadAllButton.addEventListener("click", downloadAll);

function showStatus(message, isError = false) {
  statusMessage.textContent = message;
  statusMessage.classList.toggle("error", isError);
}

function formatSize(bytes) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function addFiles(fileList) {
  const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/bmp", "image/tiff"]);
  const selected = Array.from(fileList);
  let rejected = 0;

  for (const file of selected) {
    if (!allowedTypes.has(file.type) || file.size > 20 * 1024 * 1024) {
      rejected += 1;
      continue;
    }

    const entry = { file, objectUrl: URL.createObjectURL(file), resultUrl: null, element: null, hasStrokes: false };
    entry.element = createCard(entry);
    entries.push(entry);
    imageList.append(entry.element);
  }

  updateQueue();
  if (rejected) showStatus(`${rejected} ảnh không được thêm (định dạng không hỗ trợ hoặc lớn hơn 20 MB).`, true);
  else if (selected.length) showStatus("");
}

function createCard(entry) {
  const card = cardTemplate.content.firstElementChild.cloneNode(true);
  const image = card.querySelector(".preview-image");
  const canvas = card.querySelector(".mask-canvas");
  const context = canvas.getContext("2d");
  const brushSlider = card.querySelector(".brush-size");
  const resultRow = card.querySelector(".result-row");

  image.src = entry.objectUrl;
  image.alt = `Ảnh xem trước ${entry.file.name}`;
  card.querySelector(".file-name").textContent = entry.file.name;
  card.querySelector(".file-size").textContent = formatSize(entry.file.size);

  image.addEventListener("load", () => {
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    syncCanvasBounds();
  });
  const syncCanvasBounds = () => {
    const wrapper = card.querySelector(".preview-wrap");
    canvas.style.width = `${image.clientWidth}px`;
    canvas.style.height = `${image.clientHeight}px`;
    canvas.style.left = `${(wrapper.clientWidth - image.clientWidth) / 2}px`;
    canvas.style.top = `${(wrapper.clientHeight - image.clientHeight) / 2}px`;
  };
  new ResizeObserver(syncCanvasBounds).observe(card.querySelector(".preview-wrap"));

  let drawing = false;
  let previousPoint = null;
  const pointFromEvent = (event) => {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * (canvas.width / bounds.width),
      y: (event.clientY - bounds.top) * (canvas.height / bounds.height),
      scale: canvas.width / bounds.width,
    };
  };

  canvas.addEventListener("pointerdown", (event) => {
    drawing = true;
    canvas.setPointerCapture(event.pointerId);
    previousPoint = pointFromEvent(event);
    drawStroke(previousPoint, previousPoint, context, brushSlider.value);
    entry.hasStrokes = true;
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drawing) return;
    const nextPoint = pointFromEvent(event);
    drawStroke(previousPoint, nextPoint, context, brushSlider.value);
    previousPoint = nextPoint;
    entry.hasStrokes = true;
  });
  canvas.addEventListener("pointerup", () => { drawing = false; previousPoint = null; });
  canvas.addEventListener("pointercancel", () => { drawing = false; previousPoint = null; });

  card.querySelector(".erase-mask").addEventListener("click", () => {
    context.clearRect(0, 0, canvas.width, canvas.height);
    entry.hasStrokes = false;
  });
  card.querySelector(".remove-checkbox").addEventListener("change", (event) => {
    canvas.style.pointerEvents = event.target.checked ? "auto" : "none";
    canvas.style.opacity = event.target.checked ? "1" : "0";
  });
  entry.setResult = (message, kind, url, filename) => {
    resultRow.hidden = false;
    const messageElement = card.querySelector(".result-message");
    messageElement.textContent = message;
    messageElement.className = `result-message ${kind}`;
    const link = card.querySelector(".download-link");
    if (url) {
      link.href = url;
      link.download = filename;
      link.hidden = false;
    } else {
      link.hidden = true;
    }
  };
  return card;
}

function drawStroke(from, to, context, brushWidth) {
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(to.x, to.y);
  context.lineWidth = Number(brushWidth) * from.scale;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = "rgba(255, 48, 32, 0.8)";
  context.stroke();
}

function updateQueue() {
  const count = entries.length;
  const completedCount = entries.filter((entry) => Boolean(entry.resultUrl)).length;
  queueHeader.hidden = count === 0;
  imageCount.textContent = count ? `(${count})` : "";
  restoreButton.disabled = count === 0 || isProcessing;
  restoreButton.querySelector("span:first-child").textContent = isProcessing ? "Đang phục chế..." : "Phục chế ảnh";
  downloadAllButton.hidden = completedCount === 0;
  downloadAllButton.disabled = isProcessing || completedCount === 0;
  downloadAllButton.querySelector("span:first-child").textContent =
    completedCount > 1 ? `Tải tất cả (${completedCount})` : "Tải tất cả";
}

function clearAll() {
  if (isProcessing) return;
  for (const entry of entries) {
    URL.revokeObjectURL(entry.objectUrl);
    if (entry.resultUrl) URL.revokeObjectURL(entry.resultUrl);
  }
  entries.length = 0;
  imageList.replaceChildren();
  updateQueue();
  showStatus("");
}

async function restoreOne(entry) {
  const endpoint = `${apiInput.value.trim().replace(/\/+$/, "")}/api/restore`;
  const formData = new FormData();
  formData.append("image", entry.file, entry.file.name);

  const checkbox = entry.element.querySelector(".remove-checkbox");
  const maskCanvas = entry.element.querySelector(".mask-canvas");
  if (checkbox.checked && entry.hasStrokes && maskCanvas.width && maskCanvas.height) {
    const maskBlob = await new Promise((resolve) => maskCanvas.toBlob(resolve, "image/png"));
    if (maskBlob) formData.append("mask", maskBlob, "mask.png");
  }

  const response = await fetch(endpoint, { method: "POST", body: formData });
  if (!response.ok) {
    let message = `Dịch vụ trả về lỗi ${response.status}.`;
    if (response.headers.get("content-type")?.includes("application/json")) {
      const data = await response.json();
      if (data.error) message = data.error;
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  if (entry.resultUrl) URL.revokeObjectURL(entry.resultUrl);
  entry.resultUrl = URL.createObjectURL(blob);
  const filename = `${entry.file.name.replace(/\.[^.]+$/, "") || "restored-image"}.jpg`;
  entry.resultFilename = filename;
  entry.setResult("Đã phục chế xong", "success", entry.resultUrl, filename);
}

async function downloadAll() {
  if (isProcessing) return;
  const completed = entries.filter((entry) => Boolean(entry.resultUrl));
  if (!completed.length) return;

  for (let index = 0; index < completed.length; index += 1) {
    const entry = completed[index];
    const link = document.createElement("a");
    link.href = entry.resultUrl;
    link.download = entry.resultFilename || `${entry.file.name.replace(/\.[^.]+$/, "") || "restored-image"}.jpg`;
    document.body.append(link);
    link.click();
    link.remove();
    if (index < completed.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
  }
  showStatus(`Đã bắt đầu tải ${completed.length} ảnh.`);
}

async function processImages() {
  if (!entries.length || isProcessing) return;
  const serviceUrl = apiInput.value.trim().replace(/\/+$/, "");
  if (!serviceUrl) {
    showStatus("Hãy nhập và lưu địa chỉ backend Render trước khi phục chế.", true);
    apiInput.focus();
    return;
  }
  if (!/^https?:\/\/.+/i.test(serviceUrl)) {
    showStatus("Địa chỉ dịch vụ không hợp lệ.", true);
    return;
  }

  isProcessing = true;
  updateQueue();
  showStatus(`Đang phục chế ${entries.length} ảnh...`);
  let completed = 0;
  let failed = 0;
  let nextIndex = 0;

  const worker = async () => {
    while (nextIndex < entries.length) {
      const entry = entries[nextIndex++];
      entry.setResult("Đang xử lý...", "", null, "");
      try {
        await restoreOne(entry);
        completed += 1;
      } catch (error) {
        failed += 1;
        if (entry.resultUrl) {
          URL.revokeObjectURL(entry.resultUrl);
          entry.resultUrl = null;
          entry.resultFilename = "";
        }
        entry.setResult(error.message || "Không thể xử lý ảnh.", "error", null, "");
      }
      showStatus(`Đã xử lý ${completed + failed}/${entries.length} ảnh.`);
    }
  };

  await Promise.all(Array.from({ length: Math.min(maxImagesPerRun, entries.length) }, worker));
  isProcessing = false;
  updateQueue();
  showStatus(
    failed
      ? `Hoàn tất: ${completed} ảnh thành công, ${failed} ảnh gặp lỗi.`
      : `Hoàn tất ${completed} ảnh. Bạn có thể tải từng ảnh hoặc bấm Tải tất cả.`,
  );
}
