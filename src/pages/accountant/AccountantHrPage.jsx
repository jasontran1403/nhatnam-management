/*
 * ACCOUNTANT HR PAGE — "Quản lý nhân sự" cho Kế Toán Trưởng (12/2026)
 *
 * Gộp 2 báo cáo READ-ONLY vào 1 nav item duy nhất:
 *   - Tab "Lương"  → {@link AccountantSalaryViewPage} (bảng lương theo tháng,
 *                    chỉ các tháng đã tính).
 *   - Tab "Thưởng" → {@link AccountantBonusViewPage} (báo cáo thưởng 5 phòng —
 *                    đã có sẵn, giữ nguyên).
 *
 * Việc TÍNH lương/thưởng vẫn nằm ở Chủ tịch — trang này chỉ để xem.
 */

import { useState } from 'react';
import { Wallet, Award } from 'lucide-react';
import AccountantSalaryViewPage from './AccountantSalaryViewPage';
import AccountantBonusViewPage from './AccountantBonusViewPage';

const TABS = [
  { key: 'salary', label: 'Lương',  icon: Wallet },
  { key: 'bonus',  label: 'Thưởng', icon: Award },
];

export default function AccountantHrPage() {
  const [tab, setTab] = useState('salary');

  return (
    <div>
      {/* Thanh chuyển tab — sticky trên đầu để luôn thấy khi cuộn bảng dài */}
      <div className="sticky top-0 z-40 bg-canvas/95 backdrop-blur-sm border-b border-hairline/60
                      px-5 pt-4 pb-2">
        <div className="flex gap-1.5">
          {TABS.map(t => {
            const active = tab === t.key;
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-bold
                  whitespace-nowrap border transition-colors
                  ${active
                    ? 'bg-chrome text-white border-chrome'
                    : 'bg-surface text-ink border-hairline-2 hover:border-gold/50'}`}>
                <Icon size={14} className={active ? 'text-gold' : 'text-muted'} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Chỉ mount tab đang xem — tránh gọi API thừa của tab còn lại. */}
      {tab === 'salary' ? <AccountantSalaryViewPage /> : <AccountantBonusViewPage />}
    </div>
  );
}
