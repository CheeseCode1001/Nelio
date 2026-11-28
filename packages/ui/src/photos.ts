export type PhotoKey = "p1" | "p2" | "p3" | "p4" | "p5" | "p6" | "p7" | "p8" | "p9" | "p10"
  // Studio and tool photos added with the dark-default refresh (28 Nov 2026).
  | "s1" | "s2" | "s3" | "s4" | "s5" | "s6" | "s7" | "s8" | "s9" | "s10" | "s11" | "s12" | "s13" | "s14";

/** File names in docs/design/E_hifi/photos (shipped from /photos until the CDN exists). */
export const PHOTO_FILES: Record<PhotoKey, string> = {
  p1: "p1-host-glasses.jpg", p2: "p2-host-books.jpg", p3: "p3-host-cap.jpg", p4: "p4-host-beard.jpg", p5: "p5-host-dark.jpg",
  p6: "p6-host-sofa.jpg", p7: "p7-host-blue.jpg", p8: "p8-host-blonde.jpg", p9: "p9-host-wide.jpg", p10: "p10-host-green.jpg",
  s1: "s1-studio-wide.jpg", s2: "s2-tool-clipping.jpg", s3: "s3-tool-generate.jpg", s4: "s4-tool-transform.jpg", s5: "s5-tool-voice.jpg",
  s6: "s6-tool-editor.jpg", s7: "s7-tool-script.jpg", s8: "s8-tool-posts.jpg", s9: "s9-tool-image.jpg", s10: "s10-tool-templates.jpg",
  s11: "s11-tool-remix.jpg", s12: "s12-home-a.jpg", s13: "s13-home-b.jpg", s14: "s14-usecases.jpg",
};
export const photoSrc = (k: PhotoKey, base = "/photos") => `${base}/${PHOTO_FILES[k]}`;
