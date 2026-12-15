// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestRetroEdit } from '../server/retro-advice.mjs';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';
test('optional editor context stays separate from editable fields and image bytes are never prompt text', async () => {
  const sent = [];
  const byok = {
    loadRawConfig: () => ({ preferredBrain: 'openai' }),
    pickAvailableLlm: () => 'openai',
    generateMultimodalText: async request => {
      sent.push(request);
      return { text: JSON.stringify({ summary: '保留按钮', patch: {} }) };
    }
  };
  const body = { kind: 'widget', selection: { text: '打开', editable: ['color'] }, prompt: '清晰一点' };
  const picture =
    'data:image/png;base64,' + Buffer.from(encodeRgbaToPng(1, 1, new Uint8Array([1, 2, 3, 255]))).toString('base64');
  await suggestRetroEdit({ ...body, context: { tree: 'form', picture } }, byok);
  assert.equal(sent[0].attachments[0]?.dataUrl, picture);
  assert.deepEqual(JSON.parse(sent[0].userPrompt).context, { tree: 'form' });
  for (const context of [{ picture: 'invalid' }, { tree: 'a'.repeat(32000) }, { extra: 'unexpected' }, { nearby: [1] }])
    await assert.rejects(suggestRetroEdit({ ...body, context }, byok), { status: 400 });
  assert.equal(sent.length, 1);
  await assert.rejects(
    suggestRetroEdit(
      { ...body, context: { picture } },
      { loadRawConfig: () => ({ preferredBrain: 'local-cli' }), resolveLocalClis: () => [{ id: 'codex' }] }
    ),
    { status: 400 }
  );
});
