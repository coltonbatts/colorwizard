# Known limitations

**All tools**
- sRGB pictures only. Embedded profiles are converted by the browser; CMYK, RAW, log and HDR are not handled.
- Analysis runs on a reduced copy (1024 px by default). The size is shown.
- At most 255 colors. Nothing is saved between sessions except files you save.

**STRATA**
- Layers are the picture's tones, not depth.
- Thin-part warnings are measured on the traced pixels, so they are estimates. Nothing has been cut; there is no allowance for the width of the cut.
- Loose pieces are listed, not bridged.

**EDITION**
- Plates meet edge to edge: no trapping, overprint, halftone, dot gain or press color.
- Edges beside transparency can be off by up to about a pixel.
- Colors are screen colors.

**PALETTE DIRECTOR**
- "Average miss" is a color difference on screen. It does not judge whether a palette is good.
- No Adobe palette files: that format has not been validated.

**CONTINUITY**
- Two stills. The light ratio compares displayed light, not exposure, and must not be read as stops.
- "Find the best fit nearby" handles small moves, turns and scale. It does not correct perspective by itself and can settle on a wrong fit in repeating patterns; the match score is shown.

**CONTRAST INSPECTOR**
- Not an accessibility check. It borrows the WCAG formula as a ruler.
- Telling a fade from an edge uses two cutoffs set by eye on the sample print, two photographs and made-up fades. "Count smooth fades as edges" turns the rule off.

**Desktop build**
- On this Mac (macOS 27.3, Rust 1.88) cargo's default release stripping produces libraries that will not load, and the build stops. STRATA's `Cargo.toml` turns stripping off. **ColorWizard's desktop release uses the same defaults and the same crates, so it will probably fail here too.** I did not try it or change it.
- Homebrew's `cargo` on this Mac does not start (missing `libllhttp.9.4`). Use the one in `~/.cargo/bin`.
