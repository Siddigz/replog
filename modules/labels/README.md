# Reading the name on a machine

Takes a photo with the phone's camera app and gives the lines of text in it. It works offline, needs no permission, and
deletes the photo before reading it.

`android/src/main/assets/labels` has the two models of [PP-OCRv6 tiny](https://github.com/PaddlePaddle/PaddleOCR), under the
[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), unchanged:

- `find.onnx`, which finds text: `inference.onnx` of `PaddlePaddle/PP-OCRv6_tiny_det_onnx` at 2ba1506c0380b8f0b03dd142459aac66d4421f6c
- `read.onnx`, which reads a line, and `letters.txt`, its letters: `PaddlePaddle/PP-OCRv6_tiny_rec_onnx` at 2612ab37152ae0a677521bae4e1e3d4fb4cf7c30

They run on [ONNX Runtime](https://github.com/microsoft/onnxruntime) 1.22.0 (MIT). **Do not raise it without a look inside:**
by 1.32.0 the Android library has internet access and a part that sends usage figures to Microsoft.

## Taking it out

Delete `modules/labels`, `src/core/labels.ts`, `src/core/labels.test.ts` and `src/ui/LabelButton.tsx`, and the lines with
`LabelButton` and `likely` in `src/ui/AddMachineSheet.tsx`. Then the row in `docs/design.md` and the part in the README.
