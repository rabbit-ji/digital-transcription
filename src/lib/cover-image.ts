/**
 * (브라우저 전용) 사용자가 올린 표지 사진을 썸네일 크기로 줄여 data URL 문자열로 만든다.
 * 원본 사진(수 MB)을 그대로 DB에 넣지 않고, 화면 표시에 필요한 만큼만(보통 5~15KB) 저장하기 위함.
 * 화면에서 표지는 최대 64px 너비로 보이므로, 고해상도 화면(2배)을 고려해 128×192 안으로 맞춘다.
 */

const MAX_WIDTH = 128;
const MAX_HEIGHT = 192;
const WEBP_QUALITY = 0.7;
const JPEG_QUALITY = 0.75;

export async function resizeCoverImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("이미지 파일만 올릴 수 있어요");
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("이 사진 형식은 읽을 수 없어요. JPG나 PNG로 올려주세요");
  }

  const scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("사진을 처리하지 못했어요");
  // 투명 PNG가 검게 나오지 않도록 흰 배경을 먼저 깐다
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  // WebP가 가장 작다. 브라우저가 WebP 저장을 못 하면(PNG로 대신 나옴) JPEG로 저장한다.
  const webp = canvas.toDataURL("image/webp", WEBP_QUALITY);
  if (webp.startsWith("data:image/webp")) return webp;
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}
