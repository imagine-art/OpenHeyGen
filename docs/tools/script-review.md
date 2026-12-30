# Script review sheet

[AI Studio](ai-studio.md) · [All tools](README.md)

Send the words of a video to someone who does not use Studio, such as a client, an editor or a translator. They edit a spreadsheet, and you choose which changes to keep.

1. Open **Project menu → Script review sheet** and choose **Download Excel** or **Download CSV**. The sheet has a row for each script and each text on screen. It holds no pictures, voices or notes.
2. Ask the reviewer to edit only the **New text** column. They can sort rows, and add columns for comments. **Original** and **ID** must stay as they are, because Studio uses them to find each text and see what changed.
3. Choose **Import edited sheet**. Each change shows the text as it is now beside the new one. Clear the box of any change you do not want.
4. Select **Apply**. One undo brings all the old text back.

## Good to know

- Text that the reviewer did not touch is left alone, even if you changed it in Studio after the download.
- If you both changed the same text, the original in the sheet was altered, or the reviewer left the new text empty, the change starts switched off so that you can decide.
- Scenes are found by ID, so you can move them while the sheet is away. Rows for scenes or layers you removed are skipped. Rows without an ID are skipped too. Add new scenes in Studio.
- A finished scene whose script changes must be generated again. Studio says how many before you apply.
- Save CSV files as **CSV UTF-8**. In a CSV file, text that starts like a formula has a `'` in front of it. Leave it there, and Studio removes it.
- Cells in the Excel download are set to text, so `60%` or `2 May` stays as typed. If a spreadsheet app still turns new text into a number or date, Studio skips that row and tells you.
- An Excel cell holds up to 32,767 characters. For longer scripts, download CSV and edit it in a text editor. Excel can cut the text off when it opens the file. Studio skips a script that comes back cut off.

The files are made and read in your browser. Nothing is uploaded.
