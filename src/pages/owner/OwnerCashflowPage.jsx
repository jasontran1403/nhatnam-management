// src/pages/owner/OwnerCashflowPage.jsx
// Quản lý dòng tiền — dùng chung cho ADMIN & OWNER.
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { cashflowApi, bankApi } from '../../api/services';
import { useToast } from '../../components/common/Toast';
import { presetToRange } from '../../components/ui/DateRangePicker';
import DateRangePicker from '../../components/ui/DateRangePicker';
import {
  Activity, Wallet, Landmark, TrendingUp, TrendingDown, ChevronDown, ChevronUp,
  CheckCircle, AlertTriangle, FileDown, FileSpreadsheet, ShieldCheck, X, Plus, RefreshCw,
  CalendarCheck, Trash2
} from 'lucide-react';
import { BackButton, SubPageButtons } from '../../components/common/SubPageNav';
import { useLang } from '../../context/LangContext';
import { useFmt } from '../../utils/useFmt';
import { useAuth } from '../../context/AuthContext';
import DateTimePicker from '../../components/ui/DateTimePicker';

const parseVND = (s) => Number(String(s).replace(/[^\d]/g, '')) || 0;
const nf = (n) => new Intl.NumberFormat('vi-VN').format(n);

// Mệnh giá tiền mặt VNĐ đang lưu hành — phải KHỚP với CashDenominations.ALLOWED ở BE.
// Giảm dần để người đếm quỹ đi từ tờ to xuống tờ nhỏ, đúng thao tác thực tế.
// 11 mệnh giá → lưới 3 cột × 4 dòng.
const DENOMINATIONS = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000, 500, 200];

const getPresets = (t) => [
  { key: 'today', label: t('production', 'oinv_preset_today') },
  { key: 'week',  label: t('production', 'oinv_preset_week') },
  { key: 'month', label: t('production', 'oinv_preset_month') },
  { key: 'year',  label: t('production', 'oinv_preset_year') },
];

export default function OwnerCashflowPage() {
  const toast = useToast();
  const { t } = useLang();
  const { fmtCurrency, fmtDateTime } = useFmt();
  const fmtVND = (n) => (n == null) ? `0 ${t('production', 'cash_currency_suffix')}` : fmtCurrency(n);

  const PRESETS = useMemo(() => getPresets(t), [t]);

  // Trang dùng chung cho OWNER và ADMIN — nút con phải trỏ đúng nhánh route.
  const cashBase = (() => {
    const p = window.location.pathname;
    if (p.startsWith('/owner')) return '/owner';
    if (p.startsWith('/super-accountant')) return '/super-accountant';
    if (p.startsWith('/accountant')) return '/accountant';
    return '/admin';
  })();
  const [preset, setPreset] = useState('today');
  const [range, setRange] = useState(() => presetToRange('today'));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showOpenBanks, setShowOpenBanks] = useState(false);
  const [showCloseBanks, setShowCloseBanks] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  // Modal chốt/sửa số dư đầu kỳ backdated — chỉ ADMIN/OWNER/KT Trưởng mới thấy nút.
  const [showSetOpening, setShowSetOpening] = useState(false);
  const { user } = useAuth();
  const canSetBaseline = ['ADMIN', 'OWNER', 'SUPER_ACCOUNTANT'].includes(user?.role);
  const [downloading, setDownloading] = useState(false);
  // Excel GỘP (phiếu thu + phiếu chi, sort theo thời gian tạo, có đầu/cuối kỳ).
  const [downloadingXlsx, setDownloadingXlsx] = useState(false);
  const [showXlsxModal, setShowXlsxModal] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await cashflowApi.summary(range.from, range.to);
      setData(res.data?.data || res.data || null);
    } catch { toast(t('production', 'cash_toast_load_failed'), 'error'); }
    finally { setLoading(false); }
  }, [range, t, toast]);

  useEffect(() => { load(); }, [load]);

  const applyPreset = (key) => { setPreset(key); setRange(presetToRange(key)); };
  const applyCustom = (r) => { if (!r.from && !r.to) return; setPreset('custom'); setRange({ from: r.from, to: r.to }); };

  const downloadReport = async () => {
    setDownloading(true);
    try {
      const res = await cashflowApi.report(range.from, range.to);
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url; a.download = `${t('production', 'cash_report_filename')}.pdf`;
      document.body.appendChild(a); a.click(); a.remove();
      window.URL.revokeObjectURL(url);
    } catch { toast(t('production', 'cash_toast_report_failed'), 'error'); }
    finally { setDownloading(false); }
  };

  // Excel GỘP phiếu thu + phiếu chi — sort theo thời gian tạo phiếu, có dòng
  // "Số dư đầu kỳ" (0 nếu chưa chốt) và "Số dư cuối kỳ" (= đầu kỳ + tổng thu −
  // tổng chi). Cột "Số phiếu" gắn tiền tố "Phiếu Thu - …" / "Phiếu chi - …".
  // paymentType: 'ALL' | 'CASH' | 'BANK_TRANSFER'.
  const downloadReportExcel = async (paymentType = 'CASH') => {
    setDownloadingXlsx(true);
    try {
      const res = await cashflowApi.reportExcel(range.from, range.to, paymentType);
      const url = window.URL.createObjectURL(new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }));
      const a = document.createElement('a');
      a.href = url;
      a.download = paymentType === 'BANK_TRANSFER'
        ? 'so-ngan-hang-112.xlsx'
        : 'so-quy-111-tien-mat.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      window.URL.revokeObjectURL(url);
      setShowXlsxModal(false);
    } catch { toast(t('production', 'cash_toast_report_failed'), 'error'); }
    finally { setDownloadingXlsx(false); }
  };

  const opening = data?.opening;
  const closing = data?.closing;
  const incomeTotal = (Number(data?.incomeCashTotal) || 0) + (Number(data?.incomeBankTotal) || 0);
  const expenseTotal = (Number(data?.expenseCashTotal) || 0) + (Number(data?.expenseBankTotal) || 0);

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5 pb-24">
      <BackButton fallback={window.location.pathname.startsWith('/owner') ? '/owner/dashboard' : '/admin/dashboard'} />

      <div className="flex items-center gap-3">
        <Activity size={22} className="text-gold" />
        <h1 className="text-xl font-bold text-ink">{t('production', 'cash_title')}</h1>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={downloadReport} disabled={downloading}
            className="flex items-center gap-1.5 px-3 h-9 rounded-xl bg-surface border border-line text-ink text-sm font-semibold hover:border-gold transition disabled:opacity-50"
            title={t('production', 'cash_btn_report')}>
            <FileDown size={16} className="text-gold" />
            <span className="hidden sm:inline">{downloading ? t('production', 'cash_generating') : t('production', 'cash_btn_report')}</span>
          </button>
          {/* Báo cáo GỘP (Excel) — phiếu thu + phiếu chi trong 1 file,
              sắp xếp theo thời gian tạo, có dòng đầu/cuối kỳ. */}
          <button onClick={() => setShowXlsxModal(true)} disabled={downloadingXlsx}
            className="flex items-center gap-1.5 px-3 h-9 rounded-xl bg-surface border border-line text-ink text-sm font-semibold hover:border-gold transition disabled:opacity-50"
            title="Xuất sổ quỹ (Thu + Chi) theo tài khoản">
            <FileSpreadsheet size={16} className="text-emerald-600 dark:text-emerald-300" />
            <span className="hidden sm:inline">{downloadingXlsx ? 'Đang xuất...' : 'Sổ quỹ'}</span>
          </button>
          {canSetBaseline && (
            <button onClick={() => setShowSetOpening(true)}
              className="flex items-center gap-1.5 px-3 h-9 rounded-xl bg-surface border border-line text-ink text-sm font-semibold hover:border-gold transition"
              title="Chốt (hoặc chỉnh) số dư đầu kỳ cho một ngày đã qua — dùng khi khớp lại sổ sách tay.">
              <CalendarCheck size={16} className="text-indigo-500" />
              <span className="hidden sm:inline">Chốt số dư đầu kỳ</span>
            </button>
          )}
          <button onClick={() => setShowConfirm(true)}
            className="flex items-center gap-1.5 px-3 h-9 rounded-xl bg-gold text-white text-sm font-semibold hover:bg-gold-strong transition"
            title={t('production', 'cash_btn_confirm')}>
            <ShieldCheck size={16} /> <span className="hidden sm:inline">{t('production', 'cash_btn_confirm')}</span>
          </button>
          <button onClick={load} className="p-2 rounded-xl border border-line text-muted hover:bg-canvas transition"
            title={t('common', 'refresh')}>
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* Phiếu thu / Phiếu chi không còn ở sidebar — mở từ đây, có nút Quay lại. */}
      <SubPageButtons
        items={[
          { to: `${cashBase}/incomes`, label: 'Phiếu thu', icon: TrendingUp },
          { to: `${cashBase}/expenses`, label: 'Phiếu chi', icon: TrendingDown },
        ]}
      />

      <div className="flex items-center gap-2 flex-wrap">
        {PRESETS.map(p => (
          <button key={p.key} onClick={() => applyPreset(p.key)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${preset === p.key ? 'bg-gold text-white' : 'bg-surface border border-line text-muted hover:border-gold'}`}>
            {p.label}
          </button>
        ))}
        <div className="flex-shrink-0">
          <DateRangePicker from={range.from} to={range.to} onChange={applyCustom}
            placeholder={t('production', 'oinv_custom_range')} align="right" />
        </div>
      </div>

      <BankManagerPanel />

      {loading ? (
        <div className="space-y-3">{[...Array(4)].map((_, i) => <div key={i} className="h-28 bg-surface-2 rounded-2xl animate-pulse" />)}</div>
      ) : !data ? (
        <div className="text-center py-16 text-muted">{t('production', 'cash_no_data')}</div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <PositionCard title={t('production', 'cash_opening_balance')} pos={opening} expanded={showOpenBanks} onToggle={() => setShowOpenBanks(v => !v)} accent="grey" />
            <PositionCard title={t('production', 'cash_closing_balance')} pos={closing} expanded={showCloseBanks} onToggle={() => setShowCloseBanks(v => !v)} accent="gold" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-100 dark:border-emerald-500/18 rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-1">
                    <TrendingUp size={13} /> {t('production', 'cash_total_income')}
                  </p>
                  <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">{fmtVND(incomeTotal)}</p>
                </div>
              </div>
              <p className="text-xs text-emerald-600 dark:text-emerald-300 mt-1">
                {t('production', 'cash_method_cash')} {fmtVND(data.incomeCashTotal)} · {t('production', 'cash_method_bank')} {fmtVND(data.incomeBankTotal)}
              </p>
            </div>
            <div className="bg-red-50 dark:bg-red-500/10 border border-red-100 dark:border-red-500/18 rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-red-600 dark:text-red-300 font-medium flex items-center gap-1">
                    <TrendingDown size={13} /> {t('production', 'cash_total_expense')}
                  </p>
                  <p className="text-2xl font-bold text-red-600 dark:text-red-300 mt-0.5">{fmtVND(expenseTotal)}</p>
                </div>
              </div>
              <p className="text-xs text-red-500 mt-1">
                {t('production', 'cash_method_cash')} {fmtVND(data.expenseCashTotal)} · {t('production', 'cash_method_bank')} {fmtVND(data.expenseBankTotal)}
              </p>
            </div>
          </div>

          {/* ── CẢNH BÁO: khoảng truy vấn cắt ngang mốc chốt số dư đầu kỳ ──
               Mọi baseline (matched=false) trong khoảng này làm hỏng bất biến
               Đầu kỳ + Thu − Chi = Cuối kỳ: các phiếu TRƯỚC baseline đã bị
               "nuốt" vào số đã chốt rồi NHƯNG vẫn được liệt kê như flows thường.
               Chỉ cảnh báo khi khoảng BẮT ĐẦU trước baseline (tức baseline nằm
               giữa range) — nếu `from` = đúng mốc baseline + 1ms thì khớp lại,
               không cần cảnh báo. Thực tế FE chỉ biết confirmedAt ≥ from, nên
               dùng ngưỡng: baseline nằm SAU đầu NGÀY của from mới cảnh báo.
          */}
          {(() => {
            const crossed = (data.confirmations || []).filter(c =>
              c && c.matched === false
              && c.confirmedAt != null
              && c.confirmedAt >= range.from
              && c.confirmedAt <= range.to
            );
            if (crossed.length === 0) return null;
            const dateFmt = (ts) => {
              const d = new Date(ts);
              return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
            };
            // Mỗi baseline hiệu lực "đầu ngày X" được lưu ở end-of-day(X-1) =>
            // "ngày có hiệu lực" = ngày của (confirmedAt + 1 ms). Hiển thị theo
            // ngày hiệu lực để người đọc đối chiếu dễ với lúc chốt.
            const dates = Array.from(new Set(crossed.map(c => dateFmt(c.confirmedAt + 1))));
            return (
              <div className="rounded-xl border-2 border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3">
                <div className="flex items-start gap-2">
                  <AlertTriangle size={16} className="text-amber-600 dark:text-amber-300 mt-0.5 flex-shrink-0" />
                  <div className="flex-1 min-w-0 text-sm">
                    <p className="font-bold text-amber-800 dark:text-amber-200">
                      Khoảng thời gian cắt ngang mốc chốt số dư đầu kỳ
                    </p>
                    <p className="text-amber-700 dark:text-amber-200 mt-0.5">
                      Có {crossed.length} mốc chốt trong khoảng này (hiệu lực: <b>{dates.join(', ')}</b>).
                      Số liệu có thể không khớp công thức
                      {' '}<b>Đầu kỳ + Thu − Chi = Cuối kỳ</b>
                      {' '}vì các phiếu trước mốc chốt đã bị gộp vào số đã chốt,
                      nhưng vẫn hiện trong danh sách Thu/Chi.
                    </p>
                    <p className="text-amber-600 dark:text-amber-300/80 mt-1 text-xs">
                      Mẹo: để báo cáo khớp, chia khoảng theo mốc chốt — ví dụ xuất riêng
                      {' '}<i>trước mốc chốt</i> và <i>từ mốc chốt trở đi</i>.
                    </p>
                  </div>
                </div>
              </div>
            );
          })()}

          {data.confirmations?.length > 0 && (
            <div className="space-y-2">
              {data.confirmations.map(c => {
                // Baseline do nút "Chốt số dư đầu kỳ" sinh ra có reason mang tiền tố
                // "[Chốt số dư đầu kỳ]" — tô màu indigo để phân biệt với xác nhận
                // lệch tự nhiên (đếm quỹ phát hiện chênh).
                const isBackdated = !c.matched && typeof c.reason === 'string'
                  && c.reason.startsWith('[Chốt số dư đầu kỳ]');
                const bg = isBackdated
                  ? 'bg-indigo-50 dark:bg-indigo-500/10 border-indigo-100 dark:border-indigo-500/18'
                  : c.matched
                    ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-100 dark:border-emerald-500/18'
                    : 'bg-red-50 dark:bg-red-500/10 border-red-100 dark:border-red-500/18';
                const fg = isBackdated
                  ? 'text-indigo-700 dark:text-indigo-300'
                  : c.matched
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-red-600 dark:text-red-300';
                return (
                  <div key={c.id} className={`rounded-xl border p-3 ${bg}`}>
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-sm font-semibold flex items-center gap-1.5 ${fg}`}>
                        {isBackdated ? <CalendarCheck size={14} />
                          : c.matched ? <CheckCircle size={14} />
                          : <AlertTriangle size={14} />}
                        {isBackdated
                          ? (() => {
                              const accLabel = c.accountType === 'CASH' ? 'TK 111'
                                : c.accountType === 'BANK' ? 'TK 112'
                                : 'TK 111+112';
                              return <>Chốt số dư đầu kỳ <span className="px-1.5 py-0.5 rounded-md bg-indigo-200/60 dark:bg-indigo-400/20 text-[10px] font-bold ml-1">{accLabel}</span> — hiệu lực {fmtDateTime(c.confirmedAt + 1)} · {c.confirmedByName}</>;
                            })()
                          : t('production', 'cash_confirmed_at', { time: fmtDateTime(c.confirmedAt), name: c.confirmedByName })}
                      </p>
                      {/* Chỉ cho xoá baseline (matched=false); log "khớp" (matched=true) giữ làm chứng. */}
                      {canSetBaseline && !c.matched && (
                        <button
                          onClick={async () => {
                            if (!window.confirm('Xoá bản chốt số dư này? Các báo cáo sau sẽ tính lại số dư đầu kỳ.')) return;
                            try {
                              await cashflowApi.deleteBaseline(c.id);
                              toast('Đã xoá bản chốt số dư', 'success');
                              load();
                            } catch (e) {
                              toast(e?.response?.data?.message || 'Xoá thất bại', 'error');
                            }
                          }}
                          className={`flex-shrink-0 p-1.5 rounded-lg hover:bg-white/50 dark:hover:bg-black/20 ${fg}`}
                          title="Xoá bản chốt số dư này"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                    {isBackdated ? (
                      <p className="text-xs text-indigo-600 dark:text-indigo-300 mt-0.5">
                        {c.accountType !== 'BANK' && <>Tiền mặt: <b>{fmtVND(c.cashCounted)}</b></>}
                        {c.banks?.length > 0 && <>{c.accountType !== 'BANK' && ' · '}{c.banks.map(b => `${b.name}: ${fmtVND(b.balance)}`).join(' · ')}</>}
                        {c.reason && <> — <i>{c.reason.replace('[Chốt số dư đầu kỳ]', '').trim()}</i></>}
                      </p>
                    ) : c.matched ? (
                      <p className="text-xs text-emerald-600 dark:text-emerald-300 mt-0.5">{t('production', 'cash_matched')}</p>
                    ) : (
                      <p className="text-xs text-red-600 dark:text-red-300 mt-0.5">
                        {t('production', 'cash_mismatch_inline', { cash: fmtVND(c.cashCounted), reason: c.reason })}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <FlowList title={t('production', 'cash_income_list')} flows={data.incomes} kind="INCOME" />
            <FlowList title={t('production', 'cash_expense_list')} flows={data.expenses} kind="EXPENSE" />
          </div>
        </>
      )}

      {showConfirm && <ConfirmModal onClose={() => setShowConfirm(false)} onDone={() => { setShowConfirm(false); load(); }} />}

      {showSetOpening && (
        <SetOpeningBalanceModal
          onClose={() => setShowSetOpening(false)}
          onDone={() => { setShowSetOpening(false); load(); }}
        />
      )}

      {showXlsxModal && (
        <ExportXlsxModal
          downloading={downloadingXlsx}
          onClose={() => setShowXlsxModal(false)}
          onConfirm={downloadReportExcel}
        />
      )}
    </div>
  );
}

// ── Modal chọn hình thức thanh toán cho báo cáo Excel gộp Thu/Chi ──────────────
function ExportXlsxModal({ downloading, onClose, onConfirm }) {
  // Sổ quỹ phân theo tài khoản — chỉ 1 trong 2: 111-Tiền mặt hoặc 112-Chuyển khoản.
  const [paymentType, setPaymentType] = useState('CASH');
  const OPTIONS = [
    { key: 'CASH',          label: 'Tiền mặt',  desc: 'Sổ quỹ · Tài khoản 111 - Tiền Mặt' },
    { key: 'BANK_TRANSFER', label: 'Ngân hàng', desc: 'Sổ ngân hàng · Tài khoản 112 - Ngân hàng' },
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="bg-gradient-to-r from-emerald-500 to-emerald-600 px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center">
              <FileSpreadsheet size={16} className="text-white" />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm">Xuất Sổ quỹ / Sổ ngân hàng</h3>
              <p className="text-white/70 text-[10px]">Excel · định dạng sổ quỹ truyền thống</p>
            </div>
          </div>
          <button onClick={onClose}
            className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center text-white hover:bg-white/30">
            <X size={14} />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <p className="text-[10px] font-bold text-muted uppercase tracking-wider">Tài khoản</p>
          <div className="grid grid-cols-2 gap-1.5">
            {OPTIONS.map(opt => (
              <button key={opt.key} onClick={() => setPaymentType(opt.key)}
                className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  paymentType === opt.key
                    ? 'bg-emerald-500 text-white border-emerald-500'
                    : 'bg-surface text-ink-2 border-line hover:bg-surface-2'
                }`}>
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-muted italic">
            {OPTIONS.find(o => o.key === paymentType)?.desc}
          </p>
        </div>

        <div className="flex gap-2 px-5 pb-5">
          <button onClick={onClose}
            className="flex-1 py-2.5 rounded-xl border border-line text-sm text-ink-2 hover:bg-surface-2 font-medium">
            Hủy
          </button>
          <button onClick={() => onConfirm(paymentType)} disabled={downloading}
            className="flex-1 py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-semibold hover:bg-emerald-600 disabled:opacity-40 flex items-center justify-center gap-2">
            {downloading
              ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Đang xuất...</>
              : <><FileSpreadsheet size={14} /> Xuất Excel</>}
          </button>
        </div>
      </div>
    </div>
  );
}

function BankManagerPanel() {
  const toast = useToast();
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [banks, setBanks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [acc, setAcc] = useState('');
  const [saving, setSaving] = useState(false);

  const loadBanks = async () => {
    setLoading(true);
    try {
      const res = await bankApi.list();
      setBanks(res.data?.data ?? res.data ?? []);
    } catch { toast(t('production', 'cash_bank_load_failed'), 'error'); }
    finally { setLoading(false); }
  };
  useEffect(() => { if (open) loadBanks(); }, [open]); // eslint-disable-line

  const submit = async () => {
    if (!name.trim()) { toast(t('production', 'cash_bank_err_name'), 'error'); return; }
    setSaving(true);
    try {
      await bankApi.add({ name: name.trim(), accountNumber: acc.trim() || null });
      toast(t('production', 'cash_bank_added'), 'success');
      setName(''); setAcc(''); setAdding(false);
      loadBanks();
    } catch (e) { toast(e?.response?.data?.message || t('production', 'cash_bank_add_failed'), 'error'); }
    finally { setSaving(false); }
  };

  return (
    <div className="bg-surface rounded-2xl border border-line overflow-hidden">
      <button onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-canvas transition">
        <span className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Landmark size={16} className="text-gold" /> {t('production', 'cash_bank_title')}
        </span>
        {open ? <ChevronUp size={16} className="text-muted" /> : <ChevronDown size={16} className="text-muted" />}
      </button>
      {open && (
        <div className="p-4 border-t border-line space-y-3">
          <p className="text-xs text-muted">{t('production', 'cash_bank_desc')}</p>
          {loading ? (
            <p className="text-sm text-muted">{t('common', 'loading')}</p>
          ) : (
            <div className="space-y-2">
              {banks.map(b => (
                <div key={b.id || b.name} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-canvas">
                  <Landmark size={14} className="text-sky-600 dark:text-sky-300" />
                  <span className="text-sm font-medium text-ink">{b.name}</span>
                  {b.accountNumber && <span className="text-xs text-muted font-mono ml-1">{b.accountNumber}</span>}
                </div>
              ))}
              {banks.length === 0 && <p className="text-sm text-muted">{t('production', 'cash_bank_empty')}</p>}
            </div>
          )}

          {adding ? (
            <div className="flex flex-col sm:flex-row gap-2">
              <input value={name} onChange={e => setName(e.target.value)}
                placeholder={t('production', 'cash_bank_name_ph')}
                className="flex-1 px-3 py-2 rounded-xl border border-line text-sm focus:outline-none focus:border-gold" />
              <input value={acc} onChange={e => setAcc(e.target.value)}
                placeholder={t('production', 'cash_bank_acc_ph')}
                className="flex-1 px-3 py-2 rounded-xl border border-line text-sm focus:outline-none focus:border-gold" />
              <div className="flex gap-2">
                <button onClick={submit} disabled={saving}
                  className="px-4 py-2 rounded-xl bg-gold text-white text-sm font-bold hover:bg-gold-strong transition disabled:opacity-50">
                  {saving ? '...' : t('common', 'save')}
                </button>
                <button onClick={() => { setAdding(false); setName(''); setAcc(''); }}
                  className="px-4 py-2 rounded-xl border border-hairline-2 text-sm font-semibold text-muted hover:bg-canvas transition">
                  {t('common', 'cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button onClick={() => setAdding(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl border border-gold text-gold text-sm font-semibold hover:bg-gold/5 transition">
              <Plus size={15} /> {t('production', 'cash_bank_add')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function PositionCard({ title, pos, expanded, onToggle, accent }) {
  const { t } = useLang();
  const { fmtCurrency } = useFmt();
  const fmtVND = (n) => fmtCurrency(n);
  const isGold = accent === 'gold';
  return (
    <div className={`rounded-2xl border p-4 ${isGold ? 'bg-gradient-to-br from-gold/10 to-gold/5 border-gold/20' : 'bg-surface border-line'}`}>
      <p className="text-xs text-muted font-medium">{title}</p>
      <div className="flex items-center justify-between mt-2">
        <div className="flex items-center gap-2">
          <Wallet size={16} className="text-emerald-600 dark:text-emerald-300" />
          <span className="text-sm text-muted">{t('production', 'cash_method_cash')}</span>
        </div>
        <span className="text-lg font-bold text-ink">{fmtVND(pos?.cash)}</span>
      </div>
      <button onClick={onToggle} className="w-full flex items-center justify-between mt-2 group">
        <div className="flex items-center gap-2">
          <Landmark size={16} className="text-sky-600 dark:text-sky-300" />
          <span className="text-sm text-muted">{t('production', 'cash_method_bank')}</span>
          {expanded ? <ChevronUp size={13} className="text-muted" /> : <ChevronDown size={13} className="text-muted" />}
        </div>
        <span className="text-lg font-bold text-ink">{fmtVND(pos?.bankTotal)}</span>
      </button>
      {expanded && pos?.banks?.length > 0 && (
        <div className="mt-2 pl-6 space-y-1 border-t border-hairline pt-2">
          {pos.banks.map((b, i) => (
            <div key={i} className="flex items-center justify-between text-sm">
              <span className="text-muted">{b.name}</span>
              <span className="font-semibold text-ink">{fmtVND(b.balance)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="mt-3 pt-3 border-t border-hairline flex items-center justify-between">
        <span className="text-sm font-semibold text-muted">{t('common', 'total')}</span>
        <span className={`text-xl font-bold ${isGold ? 'text-gold' : 'text-ink'}`}>
          {fmtVND((Number(pos?.cash) || 0) + (Number(pos?.bankTotal) || 0))}
        </span>
      </div>
    </div>
  );
}

function FlowList({ title, flows, kind }) {
  const { t } = useLang();
  const { fmtCurrency, fmtDateTime } = useFmt();
  const fmtVND = (n) => fmtCurrency(n);
  const income = kind === 'INCOME';
  return (
    <div className="bg-surface rounded-2xl border border-line overflow-hidden">
      <div className="px-4 py-3 border-b border-line flex items-center gap-2">
        {income ? <TrendingUp size={15} className="text-emerald-600 dark:text-emerald-300" /> : <TrendingDown size={15} className="text-red-500" />}
        <span className="text-sm font-semibold text-ink">{title}</span>
        <span className="text-xs text-muted ml-auto">{flows?.length || 0}</span>
      </div>
      <div className="max-h-80 overflow-y-auto divide-y divide-hairline">
        {(!flows || flows.length === 0) ? (
          <p className="text-center py-8 text-sm text-muted">{t('production', 'cash_no_transactions')}</p>
        ) : flows.map(f => (
          <div key={f.id} className="px-4 py-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-gold">{f.number || f.voucherCode}</span>
              <span className={`text-sm font-bold ${income ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600 dark:text-red-300'}`}>
                {income ? '+' : '−'}{fmtVND(f.amount)}
              </span>
            </div>
            <p className="text-sm text-ink truncate mt-0.5">{f.reason}</p>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full font-medium ${f.paymentType === 'BANK_TRANSFER' ? 'bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300' : 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}>
                {f.paymentType === 'BANK_TRANSFER'
                  ? <><Landmark size={9} /> {f.bankName || t('production', 'cash_method_bank')}</>
                  : <><Wallet size={9} /> {t('production', 'cash_method_cash')}</>}
              </span>
              <span className="text-[10px] text-muted">{t('production', 'cash_by')} {f.createdByName}</span>
              {!income && f.approvedByName && (
                <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full font-medium bg-gold/10 text-gold-strong">
                  <ShieldCheck size={9} /> {f.approvedByName}
                </span>
              )}
              <span className="text-[10px] text-muted ml-auto">{fmtDateTime(f.at)}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Ô nhập 1 mệnh giá — dùng trong lưới 3 cột × 4 dòng ────────────────────────
function DenomCell({ denom, qty, line, onChange }) {
  const active = qty > 0;
  return (
    <div className={`rounded-xl border px-2.5 py-2 transition ${active ? 'border-gold bg-gold/5' : 'border-line bg-surface'}`}>
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-bold text-ink tabular-nums">{nf(denom)}</span>
        <span className="text-[10px] text-muted">×</span>
      </div>
      <div className="flex items-center gap-1 mt-1">
        <input
          type="text" inputMode="numeric"
          value={qty || ''}
          onChange={e => onChange(denom, e.target.value)}
          placeholder="0"
          className="w-full min-w-0 px-2 py-1.5 rounded-lg border border-line bg-surface text-sm text-right tabular-nums focus:outline-none focus:border-gold" />
        <span className="text-[10px] text-muted flex-shrink-0">tờ</span>
      </div>
      <p className={`mt-1 text-[11px] text-right tabular-nums font-medium ${active ? 'text-gold-strong' : 'text-faint'}`}>
        {nf(line)}
      </p>
    </div>
  );
}

// ── Modal xác nhận dòng tiền ──
function ConfirmModal({ onClose, onDone }) {
  const toast = useToast();
  const { t } = useLang();
  const { fmtCurrency } = useFmt();
  const fmtVND = (n) => fmtCurrency(n);
  const [banks, setBanks] = useState([]);
  // counts: { [mệnh giá]: số tờ }. Tổng tiền mặt LUÔN là số dẫn xuất, không nhập tay.
  const [counts, setCounts] = useState({});
  const [balances, setBalances] = useState({});
  const [reason, setReason] = useState('');
  const [result, setResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const [addingBank, setAddingBank] = useState(false);
  const [newBank, setNewBank] = useState('');
  const mismatchRef = useRef(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await bankApi.list();
        setBanks(res.data?.data || res.data || []);
      } catch { toast(t('production', 'cash_bank_load_failed'), 'error'); }
    })();
  }, []); // eslint-disable-line

  const setBal = (name, v) => { setBalances(p => ({ ...p, [name]: String(parseVND(v)) })); };
  const setCount = (denom, v) => {
    const q = Math.max(0, parseVND(v));
    setCounts(p => ({ ...p, [denom]: q }));
  };

  // ── TỔNG TỰ ĐỘNG ─────────────────────────────────────────────────────────
  // Đổi số lượng bất kỳ mệnh giá nào, hoặc số dư bất kỳ ngân hàng nào → cả 3 tổng
  // (tiền mặt / chuyển khoản / tổng cuối) đều tính lại ngay.
  const cashTotal = useMemo(
    () => DENOMINATIONS.reduce((s2, d) => s2 + d * (counts[d] || 0), 0),
    [counts]
  );
  const bankTotal = useMemo(
    () => banks.reduce((s2, b) => s2 + parseVND(balances[b.name] || 0), 0),
    [banks, balances]
  );
  const grandTotal = cashTotal + bankTotal;

  const addBank = async () => {
    if (!newBank.trim()) return;
    try {
      const res = await bankApi.add({ name: newBank.trim() });
      const b = res.data?.data || res.data;
      setBanks(p => [...p, b]);
      setNewBank(''); setAddingBank(false);
    } catch (e) { toast(e?.response?.data?.message || t('production', 'cash_bank_add_failed'), 'error'); }
  };

  const submit = async () => {
    const bankBalances = {};
    banks.forEach(b => { bankBalances[b.name] = parseVND(balances[b.name] || 0); });
    if (result && !result.matched && !reason.trim()) {
      toast(t('production', 'cash_err_need_reason'), 'error'); return;
    }
    setSaving(true);
    try {
      const cashDenominations = DENOMINATIONS
        .filter(d => (counts[d] || 0) > 0)
        .map(d => ({ denomination: d, quantity: counts[d] }));
      // cashCounted gửi kèm chỉ để hiển thị/log — BE tính lại từ cashDenominations.
      const res = await cashflowApi.confirm({
        cashCounted: cashTotal, cashDenominations, bankBalances, reason: reason.trim() || null,
      });
      const r = res.data?.data || res.data;
      if (!r.matched && !reason.trim()) {
        setResult(r);
        toast(t('production', 'cash_toast_mismatch'), 'warning');
        setSaving(false);
        return;
      }
      toast(r.matched ? t('production', 'cash_toast_matched') : t('production', 'cash_toast_reset'), 'success');
      onDone();
    } catch (e) {
      toast(e?.response?.data?.message || t('production', 'cash_err_confirm'), 'error');
      setSaving(false);
    }
  };

  const mismatch = result && !result.matched;

  // Auto-scroll đến khối lý do lệch khi nó xuất hiện
  useEffect(() => {
    if (mismatch && mismatchRef.current) {
      mismatchRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [mismatch]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      {/* max-w-2xl để lưới mệnh giá 3 cột không bị bóp */}
      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-hairline">
          <div className="flex items-center gap-2">
            <ShieldCheck size={20} className="text-gold" />
            <h2 className="text-lg font-bold text-ink">{t('production', 'cash_btn_confirm')}</h2>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-canvas text-muted"><X size={20} /></button>
        </div>

        <div className="overflow-y-auto flex-1 p-5 space-y-4">
          <p className="text-xs text-muted">{t('production', 'cash_confirm_desc')}</p>

          {/* ── LÝ DO (luôn hiện — bắt buộc khi lệch) ────────────────────── */}
          

          {/* ── TIỀN MẶT: đếm theo mệnh giá — lưới 3 cột × 4 dòng ────────── */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-semibold text-ink flex items-center gap-1.5">
                <Wallet size={14} className="text-emerald-600 dark:text-emerald-300" /> {t('production', 'cash_actual_cash')}
              </label>
              {cashTotal > 0 && (
                <button onClick={() => { setCounts({}); setResult(null); }}
                  className="text-xs text-muted hover:text-red-500 font-medium">Xoá hết</button>
              )}
            </div>
            <p className="text-xs text-muted mb-2">Nhập SỐ TỜ của từng mệnh giá — tổng tự cộng.</p>

            <div className="rounded-xl border border-line bg-canvas p-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {DENOMINATIONS.map(d => (
                  <DenomCell key={d} denom={d} qty={counts[d] || 0}
                    line={d * (counts[d] || 0)} onChange={setCount} />
                ))}
              </div>
              <div className="flex items-center justify-between px-3 py-2.5 mt-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-100 dark:border-emerald-500/18">
                <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">Tổng tiền mặt</span>
                <span className="text-base font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">{fmtVND(cashTotal)}</span>
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-semibold text-ink flex items-center gap-1.5">
                <Landmark size={14} className="text-sky-600 dark:text-sky-300" /> {t('production', 'cash_bank_balances')}
              </label>
              <button onClick={() => setAddingBank(a => !a)} className="text-xs text-gold font-semibold hover:underline flex items-center gap-1">
                <Plus size={12} /> {t('production', 'cash_bank_add_short')}
              </button>
            </div>
            {addingBank && (
              <div className="flex gap-2 mb-2">
                <input value={newBank} onChange={e => setNewBank(e.target.value)}
                  placeholder={t('production', 'cash_bank_new_name_ph')}
                  className="flex-1 px-3 py-2 rounded-lg border border-line text-sm focus:outline-none focus:border-gold" />
                <button onClick={addBank}
                  className="px-3 py-2 rounded-lg bg-gold text-white text-sm font-semibold">{t('common', 'add')}</button>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {banks.map(b => (
                <div key={b.id || b.name} className="flex items-center gap-2">
                  <span className="text-sm text-ink-2 w-28 flex-shrink-0 truncate">{b.name}</span>
                  <input value={balances[b.name] ? nf(parseVND(balances[b.name])) : ''}
                    onChange={e => setBal(b.name, e.target.value)}
                    placeholder="0"
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-line text-sm text-right tabular-nums focus:outline-none focus:border-gold" />
                </div>
              ))}
              {banks.length === 0 && <p className="text-xs text-muted">{t('production', 'cash_bank_empty')}</p>}
            </div>
            {banks.length > 0 && (
              <div className="flex items-center justify-between px-3 py-2.5 mt-2 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-100 dark:border-sky-500/18">
                <span className="text-sm font-semibold text-sky-800 dark:text-sky-300">Tổng chuyển khoản</span>
                <span className="text-base font-bold text-sky-700 dark:text-sky-300 tabular-nums">{fmtVND(bankTotal)}</span>
              </div>
            )}
          </div>

          {/* ── TỔNG CUỐI = tiền mặt + chuyển khoản ─────────────────────── */}
          <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-forest-deep text-white">
            <span className="text-sm font-semibold">TỔNG CỘNG</span>
            <span className="text-lg font-bold tabular-nums">{fmtVND(grandTotal)}</span>
          </div>
        </div>

        <div className="p-5 border-t border-hairline flex gap-3">
          <button onClick={onClose} className="flex-1 py-3 rounded-xl border border-hairline-2 text-sm font-semibold text-muted hover:bg-canvas transition">
            {t('common', 'cancel')}
          </button>
          <button onClick={submit} disabled={saving}
            className="flex-1 py-3 rounded-xl bg-gold text-white text-sm font-bold hover:bg-gold-strong transition disabled:opacity-50">
            {saving ? t('common', 'processing') : mismatch ? t('production', 'cash_confirm_reset') : t('production', 'cash_btn_confirm')}
          </button>
        </div>

        <div className={`rounded-xl p-4 space-y-2 transition-colors ${mismatch
            ? 'bg-red-50 dark:bg-red-500/10 border-2 border-red-300 dark:border-red-500/35'
            : 'bg-canvas border border-line'
          }`}>
            {mismatch && (
              <>
                <p className="text-sm font-bold text-red-600 dark:text-red-300 flex items-center gap-1.5">
                  <AlertTriangle size={16} /> {t('production', 'cash_mismatch_title')}
                </p>
                <div className="text-sm text-red-700 dark:text-red-300 space-y-1">
                  <div className="flex justify-between">
                    <span>{t('production', 'cash_system_cash')}</span><b>{fmtVND(result.expected?.cash)}</b>
                  </div>
                  <div className="flex justify-between">
                    <span>{t('production', 'cash_system_bank')}</span><b>{fmtVND(result.expected?.bankTotal)}</b>
                  </div>
                </div>
              </>
            )}
            <div>
              <label className={`block text-xs font-semibold mb-1 ${mismatch ? 'text-red-600 dark:text-red-300' : 'text-muted'}`}>
                {mismatch ? `${t('production', 'cash_mismatch_reason')} *` : 'Ghi chú / Lý do (bắt buộc nếu có sai lệch)'}
              </label>
              <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2}
                placeholder={mismatch ? t('production', 'cash_mismatch_reason_ph') : 'Nhập ghi chú nếu cần...'}
                className={`w-full px-3 py-2 rounded-lg text-sm bg-surface focus:outline-none focus:ring-2 ${mismatch
                  ? 'border-2 border-red-300 dark:border-red-500/40 focus:ring-red-300 dark:ring-red-500/40'
                  : 'border border-line focus:ring-gold/40'
                }`} />
            </div>
          </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Modal: Chốt (hoặc chỉnh) số dư của một THỜI ĐIỂM đã qua (chính xác tới giây).
// ──────────────────────────────────────────────────────────────────────────────
// Luồng:
//   1) User chọn THỜI ĐIỂM chốt (ngày + giờ:phút:giây) qua DateTimePicker. Phải
//      < now; mặc định = end-of-yesterday để hợp case "chốt đầu ngày hôm nay".
//   2) Mỗi lần đổi thời điểm → gọi summary(X, X) lấy số HỆ THỐNG đang tính ở
//      mốc đó → prefill tiền mặt + từng ngân hàng. User chỉ sửa cái cần đổi.
//   3) Khi lưu: FE gửi {confirmedAt: X.getTime(), cashCounted, bankBalances,
//      reason}. BE ghi baseline (matched=false) với reason "[Chốt số dư đầu kỳ]".
//   4) Các truy vấn có from > confirmedAt sẽ dùng baseline này.
// ══════════════════════════════════════════════════════════════════════════════
function SetOpeningBalanceModal({ onClose, onDone }) {
  const toast = useToast();
  const { fmtCurrency } = useFmt();
  const fmtVND = (n) => fmtCurrency(n);

  // Mặc định: 00:00:00 của HÔM NAY — khi user chọn ngày khác trong calendar,
  // giờ sẽ kế thừa 00:00:00 (khớp với "đầu ngày X" — case phổ biến nhất).
  // Dùng 00:00:00 thay cho 23:59:59 ngày hôm trước để UX trực quan hơn:
  //   · "Đầu ngày 01/08" → chọn 00:00:00 ngày 01/08 — khỏi phải lùi 1 ngày trong đầu.
  //   · Mặt khác, do positionAt(T) tìm baseline với confirmedAt < T, baseline
  //     tại 00:00:00 ngày 01/08 áp dụng cho mọi từ-ngày > 01/08 00:00:00 — nếu
  //     muốn áp cho CHÍNH 01/08, phải chọn 23:59:59 ngày 31/07. Người dùng
  //     được ghi chú rõ điều này trong hint bên dưới.
  const [when, setWhen] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [banks, setBanks] = useState([]);              // danh mục NH đang active
  const [cash, setCash] = useState('');                 // string để nhập dấu phẩy
  const [balances, setBalances] = useState({});         // { bankName: "123456" }
  const [reason, setReason] = useState('');
  const [loadingPrefill, setLoadingPrefill] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sysOpening, setSysOpening] = useState(null);   // số HT đang tính — để so sánh
  const [existing, setExisting] = useState(null);
  const [conflict, setConflict] = useState(null);
  // TÀI KHOẢN chốt — 'CASH' = sổ 111 (tiền mặt + VCB + ACB), 'BANK' = sổ 112 (Vietin).
  // Chốt 111 và 112 là 2 baseline ĐỘC LẬP: chốt 111 không ảnh hưởng 112 và ngược lại.
  const [accountType, setAccountType] = useState('CASH');
  // Helper: xét tên ngân hàng có phải Vietin không (khớp logic BE isVietin).
  const isVietinName = (name) => {
    if (!name) return false;
    const norm = name.trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    return norm.includes('vietin');
  };
  // Danh mục ngân hàng thuộc đúng scope hiển thị trong modal
  const banksInScope = useMemo(
    () => banks.filter(b => isVietinName(b.name) === (accountType === 'BANK')),
    [banks, accountType]
  );

  // Thời điểm baseline user chọn (ms, chính xác tới giây).
  // ─── Về -1ms khi gửi BE: ─────────────────────────────────────────────────
  // positionAt(T) của BE tìm baseline với confirmedAt < T (strict less-than).
  // User chọn 01/08 00:00:00 kỳ vọng baseline áp cho mọi báo cáo từ-ngày ≥ 01/08
  // 00:00:00. Nếu gửi đúng 01/08 00:00:00 thì confirmedAt < 01/08 00:00:00 FAIL
  // → baseline KHÔNG áp dụng cho opening của 01/08. Fix: trừ 1ms khi gửi để
  // baseline nằm ngay TRƯỚC moment user chọn, do đó có hiệu lực từ CHÍNH moment
  // user chọn trở đi. Các chỗ hiển thị "ngày hiệu lực" đã cộng bù +1ms sẵn.
  const confirmedAtMs = useMemo(() => (when ? when.getTime() : null), [when]);

  // 1) Nạp danh mục ngân hàng khi mở modal
  useEffect(() => {
    (async () => {
      try {
        const res = await bankApi.list();
        setBanks(res.data?.data || res.data || []);
      } catch { toast('Không tải được danh mục ngân hàng', 'error'); }
    })();
  }, []); // eslint-disable-line

  // 2) Mỗi lần đổi THỜI ĐIỂM hoặc TÀI KHOẢN (3 request song song):
  //    a) summary(T, T)                 → opening để prefill cash + banks đúng scope
  //    b) baselineAt(T-1, accountType)  → bản chốt sẵn cùng account (upsert)
  //    c) baselineConflict(T-1, ...)    → bản chốt khác trong cửa sổ ±30 ngày
  //    Chế độ upsert MIỄN check conflict (cùng moment thì không "cách nhau").
  useEffect(() => {
    if (!confirmedAtMs) return;
    setLoadingPrefill(true);
    const savedConfirmedAt = confirmedAtMs - 1; // khớp với -1ms khi submit
    Promise.all([
      cashflowApi.summary(confirmedAtMs, confirmedAtMs).catch(() => null),
      cashflowApi.baselineAt(savedConfirmedAt, accountType).catch(() => null),
      cashflowApi.baselineConflict(savedConfirmedAt, accountType).catch(() => null),
    ])
      .then(([sumRes, atRes, confRes]) => {
        const op = (sumRes?.data?.data || sumRes?.data || {}).opening;
        if (op) {
          setSysOpening(op);
          // Prefill cash chỉ khi sheet 111 (sheet 112 không dùng cash).
          if (accountType === 'CASH') {
            setCash(String(Math.round(Number(op.cash) || 0)));
          } else {
            setCash('');
          }
          // Prefill ngân hàng chỉ những cái ĐÚNG SCOPE (Vietin cho 112, non-Vietin cho 111).
          const next = {};
          (op.banks || []).forEach(b => {
            const vt = isVietinName(b.name);
            const inScope = vt === (accountType === 'BANK');
            if (inScope) next[b.name] = String(Math.round(Number(b.balance) || 0));
          });
          setBalances(next);
        }
        const found = atRes?.data?.data ?? atRes?.data ?? null;
        setExisting(found);
        if (found && typeof found.reason === 'string') {
          setReason(found.reason.replace(/^\[Chốt số dư đầu kỳ\]\s*/, ''));
        } else {
          setReason('');
        }
        const conf = found ? null : (confRes?.data?.data ?? confRes?.data ?? null);
        setConflict(conf);
      })
      .finally(() => setLoadingPrefill(false));
  }, [confirmedAtMs, accountType]);

  const setBal = (name, v) => setBalances(p => ({ ...p, [name]: String(parseVND(v)) }));

  // Tổng chỉ tính trên các NH THUỘC SCOPE của account đang chốt.
  const bankTotal = useMemo(
    () => banksInScope.reduce((s, b) => s + parseVND(balances[b.name] || 0), 0),
    [banksInScope, balances]
  );
  // Sheet 112 không có cash, chỉ cộng banks Vietin.
  const grandTotal = (accountType === 'CASH' ? parseVND(cash) : 0) + bankTotal;

  const submit = async () => {
    if (!confirmedAtMs) { toast('Chọn thời điểm chốt', 'error'); return; }
    if (confirmedAtMs >= Date.now()) {
      toast('Thời điểm chốt phải nằm trong quá khứ.', 'error'); return;
    }
    // Phòng hờ: UI đã disable nút khi conflict, nhưng chặn lần nữa kẻo race.
    if (conflict && !existing) {
      toast('Vi phạm ràng buộc 30 ngày — chọn thời điểm khác.', 'error'); return;
    }
    if (!reason.trim()) { toast('Vui lòng nhập lý do', 'error'); return; }
    // Chỉ gửi các ngân hàng thuộc đúng SCOPE của account (111 → non-Vietin; 112 → Vietin).
    // BE cũng tự filter lần nữa để đảm bảo, nhưng FE gửi gọn giúp payload sạch.
    const bankBalances = {};
    banksInScope.forEach(b => { bankBalances[b.name] = parseVND(balances[b.name] || 0); });
    setSaving(true);
    try {
      await cashflowApi.setBaseline({
        // -1ms để baseline có hiệu lực từ CHÍNH moment user chọn (xem comment
        // ở confirmedAtMs). BE dùng `confirmedAt < T` strict, nên baseline
        // nằm ngay trước moment chốt sẽ được áp cho mọi báo cáo từ moment đó.
        confirmedAt: confirmedAtMs - 1,
        accountType,                                 // "CASH" (sổ 111) hoặc "BANK" (sổ 112)
        cashCounted: accountType === 'CASH' ? parseVND(cash) : 0,
        bankBalances,
        reason: reason.trim(),
      });
      const accLabel = accountType === 'CASH' ? 'TK 111' : 'TK 112';
      toast(existing
        ? `Đã cập nhật bản chốt ${accLabel}`
        : `Đã chốt số dư đầu kỳ ${accLabel}`, 'success');
      onDone();
    } catch (e) {
      toast(e?.response?.data?.message || 'Lưu thất bại', 'error');
      setSaving(false);
    }
  };

  // Gợi ý "lệch so với hệ thống" cho từng ô — người dùng thấy ngay mình đang nắn
  // từ số nào sang số nào.
  const sysCash = sysOpening ? Math.round(Number(sysOpening.cash) || 0) : null;
  const sysBankOf = (name) => {
    if (!sysOpening) return null;
    const row = (sysOpening.banks || []).find(b => b.name === name);
    return row ? Math.round(Number(row.balance) || 0) : 0;
  };
  const cashDelta = sysCash != null ? parseVND(cash) - sysCash : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-surface rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b border-hairline">
          <div className="flex items-center gap-2">
            <CalendarCheck size={20} className="text-indigo-500" />
            <div>
              <h2 className="text-lg font-bold text-ink">Chốt số dư đầu kỳ</h2>
              <p className="text-xs text-muted">Nắn số dư ĐẦU của một ngày đã qua — khớp sổ sách tay.</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-canvas text-muted"><X size={20} /></button>
        </div>

        <div className="overflow-y-auto flex-1 p-5 space-y-4">
          {/* Toggle tài khoản — 111 (tiền mặt + non-Vietin) hay 112 (Vietin).
              Baseline của 2 account là độc lập: chốt 111 không ảnh hưởng 112. */}
          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">
              Chốt cho tài khoản <span className="text-red-500">*</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { key: 'CASH', label: 'TK 111 — Tiền mặt', desc: 'Tiền mặt + Vietcombank + ACB', icon: Wallet, color: 'emerald' },
                { key: 'BANK', label: 'TK 112 — Ngân hàng', desc: 'VietinBank', icon: Landmark, color: 'sky' },
              ].map(opt => {
                const active = accountType === opt.key;
                const Ico = opt.icon;
                return (
                  <button key={opt.key} type="button"
                    onClick={() => setAccountType(opt.key)}
                    className={`rounded-xl border-2 p-3 text-left transition ${
                      active
                        ? (opt.color === 'emerald'
                            ? 'border-emerald-400 bg-emerald-50 dark:bg-emerald-500/10'
                            : 'border-sky-400 bg-sky-50 dark:bg-sky-500/10')
                        : 'border-line bg-surface hover:border-line-strong'
                    }`}>
                    <div className="flex items-center gap-2 mb-1">
                      <Ico size={14} className={active ? (opt.color === 'emerald' ? 'text-emerald-600' : 'text-sky-600') : 'text-muted'} />
                      <span className={`text-sm font-bold ${active ? 'text-ink' : 'text-ink-2'}`}>
                        {opt.label}
                      </span>
                    </div>
                    <p className={`text-[11px] ${active ? 'text-ink-2' : 'text-muted'}`}>{opt.desc}</p>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted mt-1">
              2 tài khoản chốt <b>độc lập</b>: chốt 111 không ảnh hưởng báo cáo 112 và ngược lại.
            </p>
          </div>

          {/* Thời điểm hiệu lực — ngày + giờ:phút:giây, không chọn được tương lai */}
          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">
              Thời điểm chốt số dư <span className="text-red-500">*</span>
            </label>
            {/* maxDate = now để không cho chọn tương lai; không đặt minDate
                để cho phép lùi về bất kỳ mốc nào trong quá khứ. showSeconds
                để chọn chính xác tới giây — ví dụ "23:59:59 31/07" để chốt
                đầu ngày 01/08 chính xác. */}
            <DateTimePicker
              value={when}
              onChange={setWhen}
              maxDate={new Date()}
              showSeconds
              placeholder="Chọn thời điểm chốt..."
            />
            <p className="text-[11px] text-muted mt-1">
              Số bạn chốt có hiệu lực từ <b>chính thời điểm này</b> trở đi. Ví dụ
              muốn chốt "đầu ngày 01/08" → chọn <b>00:00:00 ngày 01/08</b>; mọi báo
              cáo có "từ ngày" ≥ 01/08 sẽ dùng số bạn chốt làm đầu kỳ.
            </p>
            {/* Chip báo "đang chỉnh bản chốt sẵn có" khi user chọn trùng moment
                với 1 baseline đã tồn tại. BE upsert theo confirmedAt nên lần
                save sẽ cập nhật bản cũ (giữ ID), không tạo bản mới. */}
            {existing && (
              <div className="mt-2 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-2.5 flex items-start gap-2">
                <AlertTriangle size={14} className="text-amber-600 dark:text-amber-300 mt-0.5 flex-shrink-0" />
                <div className="flex-1 min-w-0 text-xs">
                  <p className="font-bold text-amber-800 dark:text-amber-200">
                    Đang chỉnh bản chốt sẵn có cho {accountType === 'CASH' ? 'TK 111' : 'TK 112'}
                  </p>
                  <p className="text-amber-700 dark:text-amber-200/90 mt-0.5">
                    Tại thời điểm này đã có 1 bản chốt cho tài khoản này do <b>{existing.confirmedByName}</b>.
                    Lưu sẽ CẬP NHẬT bản đó (không tạo thêm bản mới).
                  </p>
                </div>
              </div>
            )}
            {/* Ràng buộc 30 ngày: có bản chốt khác trong cửa sổ ±30 ngày → chặn
                tạo mới. Upsert (existing != null) đã loại trước ở useEffect. */}
            {conflict && (() => {
              const effective = new Date((conflict.confirmedAt || 0) + 1);
              const effStr = `${String(effective.getHours()).padStart(2,'0')}:${String(effective.getMinutes()).padStart(2,'0')}:${String(effective.getSeconds()).padStart(2,'0')} ${String(effective.getDate()).padStart(2,'0')}/${String(effective.getMonth()+1).padStart(2,'0')}/${effective.getFullYear()}`;
              const diffDays = Math.abs((conflict.confirmedAt || 0) + 1 - confirmedAtMs) / 86400000;
              return (
                <div className="mt-2 rounded-xl border-2 border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-2.5 flex items-start gap-2">
                  <AlertTriangle size={14} className="text-rose-600 dark:text-rose-300 mt-0.5 flex-shrink-0" />
                  <div className="flex-1 min-w-0 text-xs">
                    <p className="font-bold text-rose-700 dark:text-rose-300">
                      Vi phạm ràng buộc 30 ngày
                    </p>
                    <p className="text-rose-700 dark:text-rose-300 mt-0.5">
                      Đã có bản chốt {conflict.accountType === 'BOTH' ? '(đếm quỹ toàn bộ) ' : (conflict.accountType === 'CASH' ? 'TK 111 ' : conflict.accountType === 'BANK' ? 'TK 112 ' : '')}
                      vào <b>{effStr}</b> (cách <b>{diffDays.toFixed(1)} ngày</b>) do {conflict.confirmedByName}.
                      Mỗi lần chốt {accountType === 'CASH' ? 'TK 111' : 'TK 112'} phải cách nhau <b>≥ 30 ngày</b>. Hãy chọn thời điểm khác,
                      hoặc xoá bản chốt cũ nếu muốn thay bằng bản mới ở moment gần đó.
                    </p>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Tiền mặt — CHỈ hiện cho sheet 111 */}
          {accountType === 'CASH' && (
            <div>
              <label className="block text-sm font-semibold text-ink mb-1.5 flex items-center gap-1.5">
                <Wallet size={14} className="text-emerald-600 dark:text-emerald-300" /> Tiền mặt (TK 111)
              </label>
              <div className="relative">
                <input type="text" inputMode="numeric"
                  value={cash ? nf(parseVND(cash)) : ''}
                  onChange={e => setCash(String(parseVND(e.target.value)))}
                  placeholder={loadingPrefill ? 'Đang tải số hiện tại…' : '0'}
                  disabled={loadingPrefill}
                  className="w-full px-3 py-2 pr-10 rounded-xl border border-line bg-surface text-sm text-right tabular-nums focus:outline-none focus:border-indigo-400 disabled:opacity-60" />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">đ</span>
              </div>
              {sysCash != null && (
                <p className="text-[11px] text-muted mt-1">
                  Hệ thống đang tính: <b className="tabular-nums">{fmtVND(sysCash)}</b>
                  {cashDelta !== 0 && (
                    <> · <span className={cashDelta > 0 ? 'text-emerald-600' : 'text-red-500'}>
                      {cashDelta > 0 ? '+' : ''}{nf(cashDelta)} đ
                    </span></>
                  )}
                </p>
              )}
            </div>
          )}

          {/* Từng ngân hàng — chỉ hiện các NH THUỘC SCOPE (111: non-Vietin; 112: Vietin) */}
          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5 flex items-center gap-1.5">
              <Landmark size={14} className="text-sky-600 dark:text-sky-300" />
              {accountType === 'CASH'
                ? 'Số dư ngân hàng coi như tiền mặt (TK 111)'
                : 'Số dư ngân hàng (TK 112)'}
            </label>
            <p className="text-[11px] text-muted mb-2">
              {accountType === 'CASH'
                ? 'Chỉ các ngân hàng KHÔNG phải Vietin (vd Vietcombank, ACB). Giữ nguyên số prefill nếu không muốn đổi.'
                : 'Chỉ VietinBank (hoặc ngân hàng có "vietin" trong tên). Giữ nguyên số prefill nếu không muốn đổi.'}
            </p>
            <div className="space-y-2">
              {banksInScope.map(b => {
                const sys = sysBankOf(b.name);
                const cur = parseVND(balances[b.name] || 0);
                const delta = sys != null ? cur - sys : 0;
                return (
                  <div key={b.id || b.name} className="rounded-xl border border-line p-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-ink-2 w-32 flex-shrink-0 truncate">{b.name}</span>
                      <div className="relative flex-1 min-w-0">
                        <input type="text" inputMode="numeric"
                          value={balances[b.name] ? nf(parseVND(balances[b.name])) : ''}
                          onChange={e => setBal(b.name, e.target.value)}
                          placeholder={loadingPrefill ? 'Đang tải…' : '0'}
                          disabled={loadingPrefill}
                          className="w-full px-3 py-2 pr-7 rounded-lg border border-line bg-surface text-sm text-right tabular-nums focus:outline-none focus:border-indigo-400 disabled:opacity-60" />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">đ</span>
                      </div>
                    </div>
                    {sys != null && (
                      <p className="text-[11px] text-muted mt-1 ml-32 pl-2">
                        Hệ thống: <b className="tabular-nums">{fmtVND(sys)}</b>
                        {delta !== 0 && (
                          <> · <span className={delta > 0 ? 'text-emerald-600' : 'text-red-500'}>
                            {delta > 0 ? '+' : ''}{nf(delta)} đ
                          </span></>
                        )}
                      </p>
                    )}
                  </div>
                );
              })}
              {banksInScope.length === 0 && (
                <p className="text-xs text-muted">
                  {accountType === 'CASH'
                    ? 'Chưa có ngân hàng non-Vietin.'
                    : 'Chưa có ngân hàng Vietin.'}
                </p>
              )}
            </div>
          </div>

          {/* Tổng kiểm tra */}
          <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-100 dark:border-indigo-500/18">
            <span className="text-sm font-semibold text-indigo-800 dark:text-indigo-300">Tổng đầu kỳ sẽ chốt</span>
            <span className="text-base font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">{fmtVND(grandTotal)}</span>
          </div>

          {/* Lý do */}
          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">
              Lý do <span className="text-red-500">*</span>
            </label>
            <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2}
              placeholder="VD: Chốt lại số dư đầu tháng 8 theo quyết toán tay của kế toán trưởng."
              className="w-full px-3 py-2 rounded-xl border border-line bg-surface text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300/40" />
          </div>
        </div>

        <div className="p-5 border-t border-hairline flex gap-3">
          <button onClick={onClose}
            className="flex-1 py-3 rounded-xl border border-hairline-2 text-sm font-semibold text-muted hover:bg-canvas transition">
            Huỷ
          </button>
          <button onClick={submit} disabled={saving || loadingPrefill || !!conflict}
            className={`flex-1 py-3 rounded-xl text-white text-sm font-bold transition disabled:opacity-50 disabled:cursor-not-allowed ${
              conflict ? 'bg-rose-400'
                : existing ? 'bg-amber-500 hover:bg-amber-600'
                : 'bg-indigo-500 hover:bg-indigo-600'
            }`}
            title={conflict ? 'Vi phạm ràng buộc 30 ngày — chọn thời điểm khác' : ''}>
            {saving ? 'Đang lưu…'
              : conflict ? 'Không thể lưu (vi phạm 30 ngày)'
              : existing ? 'Cập nhật bản chốt'
              : 'Chốt số dư'}
          </button>
        </div>
      </div>
    </div>
  );
}