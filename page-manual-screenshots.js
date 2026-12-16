// Same as page-screenshots.js, but pauses on every page so you can check it
// has loaded (or press play on a video) before the capture is taken.
process.argv.push('--manual');
require('./page-screenshots');
