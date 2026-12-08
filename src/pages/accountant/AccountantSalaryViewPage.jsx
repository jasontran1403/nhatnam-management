/*
 * ACCOUNTANT SALARY VIEW PAGE — Kế Toán Trưởng xem BẢNG LƯƠNG qua các tháng (12/2026)
 *
 * READ-ONLY. Mục tiêu:
 *   - Chỉ hiển thị các THÁNG ĐÃ TÍNH (calcStatus = CALCULATED hoặc PUBLISHED).
 *   - Mỗi tháng: gộp 5 bộ phận (Kế toán → Kinh doanh → Xưởng SX → Kho → Tài xế),
 *     mỗi bộ phận là 1 bảng {@link PayrollTables} (đã bỏ hết nút thao tác từ 10/2026
 *     → tự nó read-only).
 *   - 1 ô tìm chung áp cho cả 5 bộ phận.
 *
 * KHÁC với trang Bảng chấm công của Chủ tịch: KHÔNG có upload / Tính lương /
 * Public / Unpublic — việc tính lương vẫn nằm ở Chủ tịch. Trang này chỉ XEM.
 */

import { useEffect, useMemo, useState } from 'react';
import { Wallet, Search, X, Lock } from 'lucide-react';
import {
  PageHeader, SectionCard, LoadingSpinner,
} from '../../components/ui';
import { factoryPayrollApi } from '../../api/factoryPayrollApi';
import { companyPayrollApi } from '../../api/companyPayrollApi';
import { MonthPicker, PayrollTables } from '../owner/AttendanceSheetsPage';

// Thứ tự hiển thị bộ phận — khớp với CompanyPayrollSection của Chủ tịch.
const DEPARTMENTS = [
  { key: 'ACCOUNTING', label: 'Kế toán' },
  { key: 'SALES',      label: 'Kinh doanh' },
  { key: 'FACTORY',    label: 'Xưởng sản xuất' },
  { key: 'WAREHOUSE',  label: 'Kho' },
  { key: 'DRIVER',     label: 'Tài xế' },
];

const normalize = (s) => (s || '')
  .toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Trạng thái coi là "đã tính" → cho phép xem bảng lương.
const isCalculated = (st) =>
  st?.calcStatus === 'CALCULATED' || st?.calcStatus === 'PUBLISHED';

export default function AccountantSalaryViewPage() {
  // ── Danh sách THÁNG ĐÃ TÍNH (lọc từ các tháng đã qua) ─────────────────────
  const [periods, setPeriods] = useState([]);          // [{month,year,label,finalized}]
  const [loadingPeriods, setLoadingPeriods] = useState(true);
  const [selected, setSelected] = useState(null);      // {month,year}

  useEffect(() => {
    let alive = true;
    setLoadingPeriods(true);
    (async () => {
      let candidates = [];
      try {
        candidates = await factoryPayrollApi.uploadablePeriods('FACTORY') || [];
      } catch {
        candidates = [];
      }
      // Lấy trạng thái company-payroll của từng tháng → chỉ giữ tháng ĐÃ TÍNH.
      const checked = await Promise.all(
        candidates.map(async (p) => {
          try {
            const st = await companyPayrollApi.status(p.month, p.year);
            return isCalculated(st)
              ? { ...p, finalized: st.calcStatus === 'PUBLISHED' }
              : null;
          } catch {
            return null;
          }
        }),
      );
      if (!alive) return;
      const ready = checked.filter(Boolean);
      setPeriods(ready);
      // Mặc định: tháng gần nhất đã tính (uploadablePeriods trả mới → cũ).
      if (ready.length) setSelected({ month: ready[0].month, year: ready[0].year });
      setLoadingPeriods(false);
    })();
    return () => { alive = false; };
  }, []);

  if (loadingPeriods) {
    return (
      <div className="p-5 space-y-4">
        <PageHeader
          icon={Wallet}
          title="Bảng lương"
          subtitle="Xem bảng lương của 5 phòng theo từng tháng (chỉ các tháng đã tính)."
        />
        <div className="py-16 flex justify-center"><LoadingSpinner /></div>
      </div>
    );
  }

  return (
    <div className="p-5 space-y-4">
      <PageHeader
        icon={Wallet}
        title="Bảng lương"
        subtitle="Xem bảng lương của 5 phòng theo từng tháng (chỉ các tháng đã tính)."
      />

      {/* !overflow-visible để dropdown MonthPicker tràn ra ngoài card */}
      <SectionCard className="!p-4 !overflow-visible">
        {periods.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted flex flex-col items-center gap-2">
            <Lock size={20} className="opacity-60" />
            <p>Chưa có tháng nào được tính lương.</p>
            <p className="text-xs">Bảng lương sẽ hiện ở đây ngay khi Chủ tịch tính xong một tháng.</p>
          </div>
        ) : (
          <div className="flex items-center gap-3 flex-wrap">
            <MonthPicker
              periods={periods}
              value={selected}
              onChange={(p) => setSelected({ month: p.month, year: p.year })}
            />
            <span className="text-xs text-muted">
              {periods.length} tháng đã tính
            </span>
          </div>
        )}
      </SectionCard>

      {selected && (
        <SalarySection
          key={`${selected.year}-${selected.month}`}
          month={selected.month}
          year={selected.year}
        />
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════
// SALARY SECTION — gộp 5 bộ phận, mỗi bộ phận 1 bảng PayrollTables (read-only)
// ══════════════════════════════════════════════════════════════════════════
function SalarySection({ month, year }) {
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all(
      DEPARTMENTS.map(async (d) => {
        try {
          const res = await factoryPayrollApi.departmentPayroll(month, year, d.key);
          return { dept: d.key, label: d.label, data: res?.data || res, error: null };
        } catch (e) {
          return {
            dept: d.key, label: d.label, data: null,
            error: e?.response?.data?.message || e.message || 'Không tải được',
          };
        }
      }),
    ).then((results) => {
      if (!alive) return;
      // Giữ bộ phận có dữ liệu hoặc có lỗi (để báo), bỏ bộ phận rỗng.
      setSections(results.filter(r => (r.data?.rows?.length || 0) > 0 || r.error));
      setLoading(false);
    });
    return () => { alive = false; };
  }, [month, year]);

  const totalRows = sections.reduce((s, sec) => s + (sec.data?.rows?.length || 0), 0);
  const q = normalize(query);
  const totalMatches = q
    ? sections.reduce((s, sec) => s + (sec.data?.rows || [])
        .filter(r => normalize(r.userFullName).includes(q)).length, 0)
    : 0;

  if (loading) {
    return <div className="py-12 flex justify-center"><LoadingSpinner /></div>;
  }
  if (sections.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-muted">
        Chưa có dữ liệu bảng lương cho tháng {String(month).padStart(2, '0')}/{year}.
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-hairline-2 bg-canvas overflow-hidden">
      {/* Header + ô tìm chung */}
      <div className="px-5 py-4 border-b border-hairline-2 bg-surface/60
                      flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Wallet size={16} className="text-gold shrink-0" />
          <h3 className="font-bold text-sm text-ink">
            Phiếu lương · Tháng {String(month).padStart(2, '0')}/{year}
          </h3>
          <span className="text-[11px] text-muted font-semibold ml-1">
            · {totalRows} nhân viên
          </span>
        </div>
        <div className="relative shrink-0 w-full sm:w-auto">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Tìm theo tên nhân viên..."
            className="w-full sm:w-64 pl-8 pr-8 py-2 rounded-xl border border-hairline-2 text-xs
                       focus:outline-none focus:border-gold transition-colors bg-surface"
          />
          {query && (
            <button onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-faint hover:text-ink">
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {query && (
        <p className="text-[11px] text-muted px-5 pt-2">
          {totalMatches
            ? `Tìm thấy ${totalMatches} nhân viên khớp "${query}"`
            : `Không có nhân viên nào khớp "${query}"`}
        </p>
      )}

      {sections.map((sec, i) => (
        <div key={sec.dept} className={i > 0 ? 'border-t-4 border-hairline' : ''}>
          <div className="px-5 py-2.5 bg-canvas/80 border-b border-hairline flex items-center justify-between gap-3 sticky top-0 z-10">
            <h4 className="font-bold text-xs uppercase tracking-wider text-muted">{sec.label}</h4>
            <span className="text-[10px] text-faint font-semibold">
              {sec.data?.rows?.length ?? 0} nhân viên
            </span>
          </div>
          {sec.error ? (
            <div className="px-4 py-6 text-center text-xs text-red-600">Lỗi: {sec.error}</div>
          ) : (
            <PayrollTables
              data={sec.data}
              loading={false}
              preview={false}
              embedded
              externalQuery={query}
              hideHeader={i > 0}
              suppressScroll
            />
          )}
        </div>
      ))}
    </div>
  );
}
