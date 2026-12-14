// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState, type ReactNode } from 'react';

const suggestions = {
  gameplay: ['游戏逻辑', '设计一个会改变胜负的选择，用两种策略各玩一局，核对不同结果。'],
  levels: ['关卡与遭遇', '为首关和第二关设置不同的目标或解法，确认失败后能重试。'],
  interface: ['场景与界面', '把关键操作放在拇指可达处，验证新手首次操作和结算反馈。'],
  assets: ['美术与声音', '核对素材授权，让角色、环境和关键操作的视听反馈体现自己的主题。'],
  identity: ['发行信息', '使用自己的图标、名称和商店介绍，截图应来自实际游玩。']
};
type Evidence = { kind: keyof typeof suggestions; same: number; total: number; examples: string[] };
type Match = { id: string; name: string; groups: Evidence[] };
type Review = {
  status: 'review' | 'no-match' | 'incomplete';
  checked: number;
  total: number;
  defaults: string[];
  matches: Match[];
  ios: { invalid?: boolean; privacyManifest?: boolean; iosPlugins?: string[] };
};

export function StoreReview({ project, children }: { project: string; children: ReactNode }) {
  const [report, setReport] = useState<Review>();
  const [error, setError] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    setReport(undefined);
    setError(false);
    async function read() {
      try {
        const response = await fetch('/api/projects/' + encodeURIComponent(project) + '/release/originality', {
          cache: 'no-store',
          signal: request.signal
        });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!request.signal.aborted) setReport(result);
      } catch {
        if (!request.signal.aborted) setError(true);
      }
    }
    void read();
    return () => request.abort();
  }, [project, revision]);
  const summary = !report
    ? error
      ? '未能读取模板'
      : '正在比对本地模板…'
    : report.status === 'incomplete'
      ? '模板对比不完整'
      : report.matches.length
        ? '与 ' + report.matches.length + ' 个模板有相同内容'
        : report.defaults.length
          ? '发行信息待复核'
          : '未发现完全相同的检查项';
  const inputs = report?.ios;
  const services = [
    inputs?.iosPlugins?.includes('gameCenter') && 'Game Center',
    inputs?.iosPlugins?.includes('signInWithApple') && '通过 Apple 登录',
    inputs?.iosPlugins?.includes('storeKit') && 'StoreKit 2'
  ].filter(Boolean);
  return (
    <>
      <div className="store-status mobile-detail" aria-label="发行核对">
        {children}
        <p>
          当前项目 ·{' '}
          {!inputs ? (
            error ? (
              '无法读取设置'
            ) : (
              '正在读取设置…'
            )
          ) : inputs.invalid ? (
            '请检查 native/ios 下的文件名、大小及插件设置。'
          ) : (
            <>
              {inputs.privacyManifest ? '已找到隐私清单，请核对用途' : '未提供隐私清单，请核对实际用途'}
              {' · '}
              {services.length ? '已声明 ' + services.join('、') + '，请核对服务设置与签名权限' : '未声明可选插件'}
            </>
          )}
        </p>
        <span>native/ios/PrivacyInfo.xcprivacy · native/ios/plugins.json</span>
      </div>
      <details className="store-review mobile-detail" data-testid="store-review">
        <summary>原创性复核 · {summary}</summary>
        <div className="mobile-row">
          <span>仅作提示，不影响导出。{report && '已比对 ' + report.checked + ' / ' + report.total + ' 个模板。'}</span>
          <button
            type="button"
            className="mobile-link"
            disabled={!report && !error}
            onClick={() => refresh(n => n + 1)}
          >
            重新比对
          </button>
        </div>
        {error && <p>请检查本地游戏和模板目录后重试。</p>}
        {report?.status === 'incomplete' && <p>部分模板或文件缺失、超限或无法读取，请手动核对。</p>}
        {!!report?.defaults.length && <p>请在上架信息和游戏资源中核对{report.defaults.join('、')}，避免使用默认值。</p>}
        {report?.matches.map((match, index) => (
          <details key={match.id} open={index === 0} className="store-comparison">
            <summary>
              《{match.name}》· {match.groups.length} 类内容待复核
            </summary>
            {match.groups.map(({ kind, same, total, examples }) => (
              <div className="store-evidence" key={kind}>
                <div>
                  <b>
                    {suggestions[kind][0]} · {same} / {total}
                  </b>
                  <span>{examples.join('、')}</span>
                </div>
                <span>{suggestions[kind][1]}</span>
              </div>
            ))}
          </details>
        ))}
        <p>
          数字表示相同项数与模板检查项总数。对比游戏脚本、素材原文件、关卡行和发行字段，排除共享引擎与原生宿主。项目可能包含未使用的素材，结果无法判断玩法是否原创或预测审核。
        </p>
        <p>
          <b>真机复核</b>　用开发签名 IPA
          从新存档进入首关，走两条决策路线，重启后继续第二关。记录操作路径、结果和截图，说明玩家能体验到的不同。
        </p>
      </details>
    </>
  );
}
