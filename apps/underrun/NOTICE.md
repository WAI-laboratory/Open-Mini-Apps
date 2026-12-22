Underrun — notice and attribution
=================================

This mini-app is a touch-oriented port and adaptation of UNDERRUN, the
MIT-licensed js13k 2018 game by Dominic Szablewski.

Original project: https://github.com/phoboslab/underrun
Play the original: https://phoboslab.org/underrun/
Original music, "dark meat beat": Andreas Lösch (https://no-fate.net/)

Copyright (c) 2018 Dominic Szablewski.
Sonant-X synthesizer portions: Copyright (c) 2014 Nicolas Vanhoren,
Copyright (c) 2011 Marcus Geelnard, Copyright (c) 2008-2009 Jake Taylor
(zlib license).

The simulation rules, level-decoding logic, entity constants and behaviour,
WebGL shader and lighting model, aim/sprite rotation helpers, level maps,
sprite sheet, soundtrack and sound-effect definitions come from the original
repository under its MIT license, with the Sonant-X synthesizer under the zlib license. The full
license texts are carried inside the distributed package as
src/THIRD_PARTY_NOTICES.txt.

Modifications for this mini-app: modular ES modules and readable class
wrappers; a single static/dynamic vertex split in the renderer; touch
dual-stick controls plus keyboard/mouse support; responsive portrait and
landscape layout; localized English and Korean interface and terminal story;
pause/title/clear/outro overlays; local checkpoints, best score/time and sound
preference via IndexedDB; lazy audio generation and a shortened 16-pattern
music loop to reduce memory on phones; deterministic seeded level generation
and test hooks.

The mini-app's own interface, icon, layout, copy and additional code are part
of Open-Mini-Apps and distributed under the repository's MIT license.

MIT License

Copyright (c) 2018 Dominic Szablewski

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
