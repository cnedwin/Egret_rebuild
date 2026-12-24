// SPDX-License-Identifier: Apache-2.0
import React from 'react';

/** The servers that the game's code names and a package just built would not reach, each with why. */
export function UnlistedServers({ servers }: { servers?: { server: string; reason: string }[] }) {
  if (!servers?.length) return null;
  return (
    <div className="mobile-prereq" data-testid="unlisted-servers">
      <details open>
        <summary>代码里有 {servers.length} 个服务器地址，这个包连不上</summary>
        {servers.map(({ server, reason }) => (
          <div key={server}>
            <code>{server}</code> {reason}
          </div>
        ))}
      </details>
    </div>
  );
}
