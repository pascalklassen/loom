// Each kind of picture as other programs write it, 5×3 pixels.

import { expect, test } from "vitest";
import { pictureIn } from "./picture-in.ts";

test.each<[string, string, [number, number], string]>([
  [
    "JPEG",
    "jpeg",
    [5, 3],
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAFA3PEY8MlBGQUZaVVBfeMiCeG5uePWvuZHI////////////////////////////////////////////////////2wBDAVVaWnhpeOuCguv/////////////////////////////////////////////////////////////////////////wAARCAADAAUDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCKiiioOg//2Q==",
  ],
  [
    "JPEG held upright",
    "jpeg",
    [3, 5],
    "/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAFA3PEY8MlBGQUZaVVBfeMiCeG5uePWvuZHI////////////////////////////////////////////////////2wBDAVVaWnhpeOuCguv/////////////////////////////////////////////////////////////////////////wAARCAADAAUDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCKiiioOg//2Q==",
  ],
  ["GIF", "gif", [5, 3], "R0lGODdhBQADAIEAAMgeHgAAAAAAAAAAACwAAAAABQADAAAICAABCBxIsGBAADs="],
  [
    "WebP",
    "webp",
    [5, 3],
    "UklGRjAAAABXRUJQVlA4ICQAAABwAQCdASoFAAMADMDOJaACdAFAAAD+2iYRho1+LuxHGSQAAAA=",
  ],
  ["WebP without loss", "webp", [5, 3], "UklGRh4AAABXRUJQVlA4TBEAAAAvBIAAAAdQjyLXo/+BiOh/AAA="],
  [
    "WebP that is see-through",
    "webp",
    [5, 3],
    "UklGRkgAAABXRUJQVlA4WAoAAAAQAAAABAAAAgAAQUxQSAoAAAABB9CxiAhERP8DVlA4IBgAAAAwAQCdASoFAAMADMDOJaQAA3AA/uwdgAA=",
  ],
  [
    "BMP",
    "bmp",
    [5, 3],
    "Qk1mAAAAAAAAADYAAAAoAAAABQAAAAMAAAABABgAAAAAADAAAADEDgAAxA4AAAAAAAAAAAAAHh7IHh7IHh7IHh7IHh7IAB4eyB4eyB4eyB4eyB4eyAAeHsgeHsgeHsgeHsgeHsgA",
  ],
  [
    "AVIF",
    "avif",
    [5, 3],
    "AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAIgAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAABQAAAAMAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAKm1kYXQSAAoIGAhk0QENBoQyFB/3h4UV3///4sAAAJA1jjwuTpPj",
  ],
])("%s", (_name, type, [width, height], base64) => {
  const bytes = Buffer.from(base64, "base64");
  expect(pictureIn(bytes)).toEqual({ type: `image/${type}`, width, height });
  // Cut off anywhere, it is no picture or the same one, and never an error.
  for (let length = 0; length < bytes.length; length += 1) pictureIn(bytes.subarray(0, length));
});

test.each([
  ['<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30px"/>', 40, 30],
  ['\ufeff<?xml version="1.0"?>\n<!-- Quay -->\n<svg viewBox="0 0 24 12"></svg>', 24, 12],
  ["<svg width='100%' height='60' viewBox='0,0,20,10'>", 120, 60],
  ["<svg>", 300, 150],
])("a drawing: %s", (text, width, height) => {
  expect(pictureIn(Buffer.from(text))).toEqual({ type: "image/svg+xml", width, height });
});

test.each([
  "",
  "Plain words",
  "<html><svg width='4' height='3'></svg></html>",
  "\x89PNG",
  "GIF89a",
])("no picture: %s", (text) => {
  expect(pictureIn(Buffer.from(text, "latin1"))).toBeNull();
});
