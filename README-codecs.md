# Third-party audio codecs

Unmodified npm distribution files from wasm-audio-decoders (Ethan Halsall, MIT).
These libraries are loaded independently; application code does not embed them.
They are replaceable; to use a modified compatible build, replace the matching
`*.min.js` file. No signature or integrity lock restricts modification.

| Package | Version | Source commit |
|---|---|---|
| mpg123-decoder | 1.0.3 | https://github.com/eshaz/wasm-audio-decoders/tree/8f2428c1cd96b54dab74836c8471ff75fe35cbee |
| @wasm-audio-decoders/flac | 0.2.12 | https://github.com/eshaz/wasm-audio-decoders/tree/8f41ee11e769951eeefe56e56ed5080994d3b02d |
| ogg-opus-decoder | 1.7.5 | https://github.com/eshaz/wasm-audio-decoders/tree/d2abc8ebe4ab3a322475934be141bc11f1af0419 |
| @wasm-audio-decoders/ogg-vorbis | 0.1.20 | https://github.com/eshaz/wasm-audio-decoders/tree/6fe55b9a29543d0a5a2d896338c39199a81d9a58 |

Bundled decoders: libmpg123 (LGPL 2.1), libFLAC, libogg, libopus, libvorbis
(BSD-style licenses), zlib/puff (zlib license). See separate license texts.
mpg123 copyright (c) 1995–2020 by Michael Hipp and others.

Corresponding mpg123 source: `mpg123-source.tar.gz` (commit
08247b317163175e62035893af3ff9e71a5dfefd) and
`mpg123-wrapper-build-source.tar.gz` (build files, common and mpg123 decoder
sources, no test corpora). To rebuild, extract wrapper source, extract mpg123
source into its modules/mpg123 directory, install the Emscripten SDK and Node
dependencies using upstream Makefile / build.js and package-lock files; see
the upstream repository for full build instructions and dependency submodules.
The original complete source tree is linked above. Other submodule sources:
https://github.com/xiph/flac/tree/1507800de4b70e21be71f38caa0d9079d0bc6e45 ,
https://github.com/xiph/ogg/tree/3069cc2bb44160982cdb21b2b8f0660c76b17572 ,
https://github.com/xiph/opus/tree/ddbe48383984d56acd9e1ab6a090c54ca6b735a6 ,
https://github.com/xiph/vorbis/tree/84c023699cdf023a32fa4ded32019f194afcdad0 ,
https://github.com/madler/zlib/tree/master/contrib/puff .
