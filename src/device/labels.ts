// Reading the name on a machine, which only a phone can do.
import { labels } from '../../modules/labels';

/** The text in a photo that is taken now, or null without one. The photo is deleted before it is read, and nothing leaves the phone. */
export const photographLabel = async () => labels().photographLabel();

/** What it is made with, for the screen with credits. `files` are the licences that have to come along. */
export const LABEL_CREDITS = [
  { name: 'PP-OCRv6 tiny', by: 'PaddlePaddle', at: 'github.com/PaddlePaddle/PaddleOCR', licence: 'Apache License 2.0', files: ['pp-ocr.txt'] },
  {
    name: 'ONNX Runtime', by: 'Microsoft', at: 'github.com/microsoft/onnxruntime', licence: 'MIT License',
    files: ['onnxruntime.txt', 'onnxruntime-third-party.txt'],
  },
];

/** The text of one of the `files`. That of the third parties has over 6,000 lines. */
export const readLicence = async (file: string) => labels().readLicence(file);
