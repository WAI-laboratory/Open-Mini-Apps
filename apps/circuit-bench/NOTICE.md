# Notice

Circuit Bench is an original mini-app in Open-Mini-Apps.

Its **Schematic** lab was inspired by open-source browser circuit simulators, especially [CircuitJS1](https://github.com/pfalstad/circuitjs1) by Paul Falstad and Iain Sharp (GPL-2.0): a live schematic with moving current dots, voltage readouts, inline part editing and click-to-toggle switches.

Its **Board** lab was inspired by the Arduino-style simulator experience popularized by [Wokwi](https://wokwi.com) and [Tinkercad Circuits](https://www.tinkercad.com/circuits): a virtual microcontroller board, a parts tray, a sketch editor, interactive inputs and outputs, a serial monitor and starter sketches. The feature survey also consulted public documentation for Wokwi, Tinkercad Circuits and [AVR8js](https://github.com/wokwi/avr8js).

No source code, assets, fonts, circuit files, board artwork, logos or branding from CircuitJS1, Wokwi, Tinkercad, AVR8js or Arduino are included. The DC solver, interpreter, renderer, presets, icons, board illustration and copy in this folder were written from scratch for this repository and are licensed under the repository's MIT license.

The DC solver follows the standard modified nodal analysis method from electrical engineering textbooks. The Board lab runs a small, original interpreter for an Arduino-style sketch subset — it does not compile C++ or emulate an AVR chip. Both labs are educational models, not SPICE engines or hardware certification tools.
