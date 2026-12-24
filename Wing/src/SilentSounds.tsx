// SPDX-License-Identifier: Apache-2.0
import React from 'react';

/** The sounds that a package just built would not play, as the packer found them, each with why. */
export function SilentSounds({ sounds }: { sounds?: { file: string; reason: string }[] }) {
  if (!sounds?.length) return null;
  return (
    <div className="mobile-prereq" data-testid="silent-sounds">
      <details open>
        <summary>{sounds.length} 个声音文件在这个包里可能没有声音</summary>
        {sounds.map(({ file, reason }) => (
          <div key={file}>
            <code>{file}</code> {reason}
          </div>
        ))}
      </details>
    </div>
  );
}
