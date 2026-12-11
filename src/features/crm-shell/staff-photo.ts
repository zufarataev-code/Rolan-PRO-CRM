/** Accept only small embedded raster photos like those produced by Team's photo uploader. */
export function currentStaffPhoto(photo: unknown): string | null {
  return typeof photo === "string" && photo.length <= 160_000
    && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(photo) ? photo : null;
}
