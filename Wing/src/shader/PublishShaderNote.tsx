// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react';

interface Problem {
  path: string;
  line: number;
  severity: 'error' | 'warning';
  message: { zh: string };
}
interface Item {
  key: string;
  name: string;
  problems: Problem[];
}

/**
 * Says before a build that custom shaders of the game do not compile. The build goes on: what has such a shader is
 * drawn as it is without one, as on the stage.
 */
export function PublishShaderNote({ projectId }: { projectId: string }) {
  const [broken, setBroken] = useState<Item[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    setBroken([]);
    fetch('/api/projects/' + encodeURIComponent(projectId) + '/shaders', { signal: controller.signal })
      .then(answer => (answer.ok ? answer.json() : undefined))
      .then((found?: { shaders?: Item[] }) => {
        const items = found?.shaders ?? [];
        setBroken(items.filter(item => item.problems.some(problem => problem.severity === 'error')));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [projectId]);
  if (broken.length === 0) return null;
  return (
    <div className="egs-form" data-testid="shader-publish-status">
      <strong>有 {broken.length} 个着色器写错了，导出后不会生效</strong>
      <small>可以照常导出。用到它们的对象会按没有着色器的样子画。想让效果生效，请先在着色器面板里改好。</small>
      {broken.slice(0, 5).map(({ key, name, problems }) => {
        const first = problems.find(problem => problem.severity === 'error')!;
        return (
          <small key={key}>
            {name || key}（{first.path} 第 {first.line} 行）：{first.message.zh}
          </small>
        );
      })}
      {broken.length > 5 && <small>还有 {broken.length - 5} 个没有列出。</small>}
    </div>
  );
}
