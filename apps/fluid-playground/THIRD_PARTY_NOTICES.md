# Third-party notices — Fluid Playground

The fluid solver and the GLSL shader sources in `src/simulation.js` and
`src/shaders.js` are adapted from **WebGL-Fluid-Simulation** by Pavel
Dobryakov, used under the MIT License:

- Upstream: https://github.com/PavelDoGreat/WebGL-Fluid-Simulation
- Copyright (c) 2017 Pavel Dobryakov

Adaptations for Fluid Playground include: modular ES modules, WebGL 1 and 2
capability checks, adaptive quality and framebuffer resizing, an ink-on-paper
display path for light backgrounds, procedural stars and grain (replacing the
upstream dithering image), context-loss recovery, a reliable RGBA8 capture
path, and a mobile-first interface.

The full license text is carried inside the distributed package as
`THIRD_PARTY_NOTICES.txt`.

No other third-party code, fonts, images, or assets are included. The app
icon, interface, presets, modes, copy, and remaining modules are original to
this repository.

---

## MIT License

Copyright (c) 2017 Pavel Dobryakov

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
