-- How documents open, the same in every document and window: text size, and page width when expanded. NULL is the app default.
ALTER TABLE kipster.interface_preferences
  ADD COLUMN document_text_size text CHECK (document_text_size IN ('small', 'default', 'large')),
  ADD COLUMN document_width text CHECK (document_width IN ('default', 'wide', 'full'));
