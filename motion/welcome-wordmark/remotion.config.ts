import { Config } from '@remotion/cli/config';

// The ground is the app's own paper texture, read from the app's public/textures so the clip
// and the page can never drift apart (staticFile('cotton-paper.webp')).
Config.setPublicDir('../../public/textures');
Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);
Config.setChromiumOpenGlRenderer('angle');
Config.setConcurrency(4);
