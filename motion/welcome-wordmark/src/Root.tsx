import React from 'react';
import { Composition } from 'remotion';
import { ThreePrimaries, TP_FRAMES, TP_W, TP_H } from './ThreePrimaries';

export const Root: React.FC = () => (
  <>
    {/* shapes 12–64f, mix 72–102f, lockup 116f, word 112–150f, accent 152f, hold to 168f */}
    <Composition id="ThreePrimaries" component={ThreePrimaries}
      durationInFrames={TP_FRAMES} fps={30} width={TP_W} height={TP_H} />
  </>
);
