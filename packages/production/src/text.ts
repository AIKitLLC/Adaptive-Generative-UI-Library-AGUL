import type { Lang, Severity, TaskStatus } from './types.js';

const VI = {
  all: 'Tất cả', filter: 'Lọc theo trạng thái', tasks: 'Tác vụ', none: 'Chưa có tác vụ nào.', noneHere: 'Không có tác vụ ở trạng thái này.',
  steps: 'bước', now: 'Đang làm', cancel: 'Huỷ', retry: 'Thử lại', open: 'Mở kết quả', review: 'Xem và xác nhận', resend: 'Gửi lại dù có thể đã bị tính tiền',
  resendAsk: 'Yêu cầu trước có thể đã bị tính tiền. Hãy kiểm tra với dịch vụ. Vẫn gửi lại?', yes: 'Gửi lại', no: 'Không',
  engine: 'Engine', calls: 'Số lần gọi', time: 'Thời gian ước tính', cost: 'Chi phí ước tính', free: 'Miễn phí (chạy trên máy)', notKnown: 'Chưa biết',
  measured: 'đo từ {n} lần chạy', neverMeasured: 'chưa đo lần nào', priceFrom: 'giá ngày {d}, nguồn: {s}', perCall: 'mỗi lần', checking: 'Đang kiểm tra…',
  overCap: 'Nhiều hơn mức {n} lần gọi mỗi lượt bạn đã đặt.', blocked: 'Cần sửa các lỗi trên trước khi chạy.', close: 'Đóng', run: 'Chạy', runPaid: 'Đồng ý trả và chạy', runAnyway: 'Vẫn chạy',
  save: 'Lưu', required: 'Cần điền mục này', speaker: 'Nhân vật', voice: 'Giọng', rate: 'Tốc độ', language: 'Ngôn ngữ', listen: 'Nghe thử', cast: 'Bảng phân vai', noVoice: 'Chưa chọn giọng',
};
const EN: typeof VI = {
  all: 'All', filter: 'Filter by status', tasks: 'Tasks', none: 'No tasks yet.', noneHere: 'No tasks with this status.',
  steps: 'steps', now: 'Now', cancel: 'Cancel', retry: 'Retry', open: 'Open result', review: 'Review and confirm', resend: 'Send again, although it may have been charged',
  resendAsk: 'The last request may have been charged. Check with the service. Send it again?', yes: 'Send again', no: 'No',
  engine: 'Engine', calls: 'Calls', time: 'Estimated time', cost: 'Estimated cost', free: 'Free (runs on this computer)', notKnown: 'Not known',
  measured: 'measured over {n} runs', neverMeasured: 'never measured', priceFrom: 'price of {d}, source: {s}', perCall: 'per call', checking: 'Checking…',
  overCap: 'More than the {n} calls per run you allowed.', blocked: 'Fix the problems above first.', close: 'Close', run: 'Run', runPaid: 'Agree to pay and run', runAnyway: 'Run anyway',
  save: 'Save', required: 'This is needed', speaker: 'Speaker', voice: 'Voice', rate: 'Speed', language: 'Language', listen: 'Listen', cast: 'Cast', noVoice: 'No voice picked',
};
const STATUS: Record<TaskStatus, readonly [string, string]> = {
  running: ['Đang chạy', 'Running'], queued: ['Đang chờ', 'Waiting'], awaiting_confirmation: ['Chờ bạn xác nhận', 'Needs your yes'], unknown: ['Không rõ kết quả', 'Result unknown'],
  failed: ['Lỗi', 'Failed'], completed: ['Xong', 'Done'], cancelled: ['Đã huỷ', 'Cancelled'],
};
const SEVERITY: Record<Severity, readonly [string, string]> = { error: ['Lỗi', 'Error'], warning: ['Cảnh báo', 'Warning'], unknown: ['Chưa biết', 'Not known'], ok: ['Đạt', 'Fine'] };

export const STATUSES = Object.keys(STATUS) as TaskStatus[];
export const words = (lang: Lang) => (lang === 'vi' ? VI : EN);
export const statusName = (s: TaskStatus, lang: Lang) => STATUS[s][lang === 'vi' ? 0 : 1];
export const severityName = (s: Severity, lang: Lang) => SEVERITY[s][lang === 'vi' ? 0 : 1];
export const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w)\}/g, (_, k: string) => String(values[k] ?? ''));

export function duration(seconds: number, lang: Lang): string {
  const s = Math.max(1, Math.round(seconds));
  const [h, m] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60)];
  const unit = lang === 'vi' ? ['giờ', 'phút', 'giây'] : ['h', 'min', 's'];
  if (h > 0) return `${h} ${unit[0]} ${m} ${unit[1]}`;
  return m > 0 ? `${m} ${unit[1]} ${s % 60} ${unit[2]}` : `${s} ${unit[2]}`;
}

/** The amount as it is: small prices keep their digits, and an unusual currency is written after it. */
export function money(amount: number, currency: string | null | undefined, lang: Lang): string {
  const digits = new Intl.NumberFormat(lang, { minimumFractionDigits: 0, maximumFractionDigits: 6 }).format(amount);
  return currency ? `${digits} ${currency}` : digits;
}
