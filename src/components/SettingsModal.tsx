import React, { useRef, useState } from 'react';
import { Download, Monitor, Moon, RotateCcw, Sun, Upload, X } from 'lucide-react';
import type { AppSettings, PersistedWorkspace, ThemeMode } from '../types/chart';
import { exportWorkspaceJSON } from '../lib/storage';

interface SettingsModalProps {
  open: boolean;
  workspace: PersistedWorkspace;
  resolvedTheme: 'dark' | 'light';
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onImportWorkspace: (ws: PersistedWorkspace) => void;
  onResetWorkspace: () => void;
}

const THEME_OPTIONS: { id: ThemeMode; label: string; desc: string; icon: typeof Sun }[] = [
  { id: 'light', label: '흰색 (라이트)', desc: '밝은 화면', icon: Sun },
  { id: 'dark', label: '검정 (다크)', desc: '어두운 화면', icon: Moon },
  { id: 'system', label: '기기 설정 자동', desc: 'PC·폰 테마 연동', icon: Monitor },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  workspace,
  resolvedTheme,
  onClose,
  onUpdateSettings,
  onImportWorkspace,
  onResetWorkspace,
}) => {
  const [proxyInput, setProxyInput] = useState(workspace.settings.proxyUrl);
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;
  const isDark = resolvedTheme === 'dark';

  const handleSaveProxy = () => {
    onUpdateSettings({ proxyUrl: proxyInput.trim() });
    setTestStatus('저장되었습니다. 미국/한국 주식 차트가 프록시를 통해 실데이터를 불러옵니다.');
  };

  const handleTestProxy = async () => {
    const clean = proxyInput.trim().replace(/\/+$/, '');
    if (!clean) {
      setTestStatus('프록시 URL을 먼저 입력하세요.');
      return;
    }
    setTestStatus('연결 테스트 중...');
    try {
      const res = await fetch(`${clean}/api/yahoo/chart?symbol=AAPL&interval=1d&range=5d`);
      if (res.ok) {
        const json = await res.json();
        const price = json?.chart?.result?.[0]?.meta?.regularMarketPrice;
        if (!Number.isFinite(price)) throw new Error('Invalid price');
        setTestStatus(`연결 성공! (AAPL 현재가: $${price ?? 'OK'})`);
        onUpdateSettings({ proxyUrl: clean });
      } else {
        setTestStatus(`연결 실패 (HTTP ${res.status})`);
      }
    } catch {
      setTestStatus('연결 실패 — URL 또는 CORS 헤더를 확인하세요.');
    }
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as PersistedWorkspace;
        if (!parsed.panes || !parsed.watchlist) throw new Error('Invalid');
        onImportWorkspace(parsed);
        setTestStatus('워크스페이스 JSON을 성공적으로 불러왔습니다.');
      } catch {
        setTestStatus('유효하지 않은 워크스페이스 JSON 파일입니다.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div
      onClick={e => e.target === e.currentTarget && onClose()}
      className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center pt-10 sm:pt-14 px-3"
    >
      <div
        className={`w-full max-w-lg rounded-lg border shadow-2xl overflow-hidden max-h-[85dvh] flex flex-col ${
          isDark ? 'bg-[#111622] border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className={`flex items-center justify-between px-4 py-3 border-b shrink-0 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <h2 className="text-sm font-bold">설정 및 데이터 연동</h2>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-5 text-xs overflow-y-auto">
          {/* Theme Mode Selector */}
          <div className="space-y-2">
            <label className="block font-bold text-blue-500">화면 테마</label>
            <div className="grid grid-cols-3 gap-2">
              {THEME_OPTIONS.map(opt => {
                const Icon = opt.icon;
                const active = workspace.settings.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: opt.id })}
                    className={`flex flex-col items-center gap-1 p-2.5 rounded-lg border text-center transition ${
                      active
                        ? 'border-blue-500 bg-blue-500/15 text-blue-500 font-semibold'
                        : isDark
                        ? 'border-slate-700 bg-[#0b0e14] text-slate-300 hover:border-slate-500'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="text-xs leading-tight">{opt.label}</span>
                    <span className="text-[10px] opacity-70">{opt.desc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cloudflare Worker Stock Proxy */}
          <div className={`pt-4 border-t space-y-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <label className="block font-bold text-blue-500">
              미국/한국 주식 실데이터 프록시 (Cloudflare Workers URL)
            </label>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              업비트는 BTCKRW, 빗썸은 BITHUMB:BTCKRW로 검색하세요. GitHub Pages에서 미국·한국 주식 시세를
              불러오려면 저장소의 <code className={isDark ? 'text-slate-300' : 'text-slate-700'}>cloudflare-worker/</code>를 배포한 URL을 입력하세요.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={proxyInput}
                onChange={e => setProxyInput(e.target.value)}
                placeholder="https://prochart-proxy.your-name.workers.dev"
                className={`flex-1 px-2.5 py-1.5 rounded border font-mono text-xs ${
                  isDark ? 'bg-[#0b0e14] border-slate-700' : 'bg-white border-slate-300'
                }`}
              />
              <div className="flex gap-2 shrink-0">
                <button
                  onClick={handleTestProxy}
                  className={`flex-1 sm:flex-none px-2.5 py-1.5 rounded border hover:border-blue-500 ${
                    isDark ? 'border-slate-600' : 'border-slate-300'
                  }`}
                >
                  테스트
                </button>
                <button
                  onClick={handleSaveProxy}
                  className="flex-1 sm:flex-none px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                >
                  저장
                </button>
              </div>
            </div>
            {testStatus && <div className="text-[11px] text-emerald-500">{testStatus}</div>}
          </div>

          {/* Backup & Restore (Google Drive / Local JSON) */}
          <div className={`pt-4 border-t space-y-2.5 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="font-bold text-blue-500">워크스페이스 백업 / 복원 (자동 localStorage 저장 지원)</div>
            <p className="text-[11px] text-slate-400">
              차트 레이아웃, 지표, 커스텀 수식, 드로잉, 관심종목이 브라우저에 자동 저장됩니다. JSON으로 내보내어
              Google Drive 등에 백업하거나 다른 기기에서 복원할 수 있습니다.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => exportWorkspaceJSON(workspace)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded border hover:border-blue-500 ${
                  isDark ? 'border-slate-600' : 'border-slate-300'
                }`}
              >
                <Download className="w-3.5 h-3.5" /> JSON 내보내기
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded border hover:border-blue-500 ${
                  isDark ? 'border-slate-600' : 'border-slate-300'
                }`}
              >
                <Upload className="w-3.5 h-3.5" /> JSON 불러오기
              </button>
              <input ref={fileRef} type="file" accept="application/json" onChange={handleImportFile} className="hidden" />
              <button
                onClick={() => {
                  onResetWorkspace();
                  setProxyInput('');
                  setTestStatus('기본 설정으로 초기화되었습니다.');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded border border-red-500/40 text-red-500 hover:bg-red-500/10 ml-auto"
              >
                <RotateCcw className="w-3.5 h-3.5" /> 초기화
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
