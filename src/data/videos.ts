// Demonstration videos for the "In motion" section.
// The section and its table-of-contents entry appear once this list has entries.
// Put clips in public/static/videos/ and a poster frame for each in public/static/images/.
//
//   { src: 'static/videos/kitchen.mp4', poster: 'static/images/kitchen-poster.jpg',
//     title: 'Kitchen', caption: 'PromptHMR vs. SceneHMR' },
export interface Demo {
  src: string;
  poster: string;
  title: string;
  caption: string;
}

export const videos: Demo[] = [];
