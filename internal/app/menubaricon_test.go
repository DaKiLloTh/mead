package app

import (
	"bytes"
	"image/png"
	"testing"
)

// The menu bar glyphs are template images: macOS tints them, so every pixel
// must be black and only the alpha may vary. They are 44 px, which is 22 points
// at 2x, so the 18 point mug scales by whole pixels.
func TestMenuBarIconsAreTemplateImages(t *testing.T) {
	for name, data := range map[string][]byte{"idle": iconIdle, "alert": iconAlert} {
		img, err := png.Decode(bytes.NewReader(data))
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		b := img.Bounds()
		if b.Dx() != 44 || b.Dy() != 44 {
			t.Errorf("%s is %dx%d, want 44x44", name, b.Dx(), b.Dy())
		}
		drawn := 0
		for y := b.Min.Y; y < b.Max.Y; y++ {
			for x := b.Min.X; x < b.Max.X; x++ {
				r, g, bl, a := img.At(x, y).RGBA()
				if a == 0 {
					continue
				}
				drawn++
				if r != 0 || g != 0 || bl != 0 {
					t.Fatalf("%s has a coloured pixel at %d,%d", name, x, y)
				}
			}
		}
		if drawn < 300 {
			t.Errorf("%s draws only %d pixels", name, drawn)
		}
	}
	if bytes.Equal(iconIdle, iconAlert) {
		t.Error("the alert glyph is the same as the idle one")
	}
}
