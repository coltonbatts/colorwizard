import React from 'react';
import { Composition } from 'remotion';
import { ThreePrimaries, TP_FRAMES, TP_W, TP_H } from './ThreePrimaries';
import { PrimariesInk, PI_FRAMES, PI_W, PI_H } from './PrimariesInk';

export const Root: React.FC = () => (
  <>
    {/* shapes 12–64f, mix 72–102f, lockup 116f, word 112–150f, accent 152f, hold to 168f */}
    <Composition id="ThreePrimaries" component={ThreePrimaries}
      durationInFrames={TP_FRAMES} fps={30} width={TP_W} height={TP_H} />
    {/* brief v2: entrances 0–28f, meeting 26–41f, heart 40–54f, load 54–58f, letters 61–84f, button 86–93f, hold to 108f */}
    <Composition id="PrimariesInk" component={PrimariesInk}
      durationInFrames={PI_FRAMES} fps={30} width={PI_W} height={PI_H} />
  </>
);
