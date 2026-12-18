/**
 * TUDev Workshop RSVP Google Form Generator — Google Apps Script Web App
 *
 * Deploy ONCE while signed into tudev-ops@example.com:
 *   1. Open https://script.google.com (signed into tudev-ops@example.com) -> New Project
 *   2. Paste this entire file into Code.gs and Save
 *   3. Optional: Project Settings -> Script Properties -> add TUDEV_FORMS_WEBHOOK_SECRET
 *   4. Click Deploy -> New deployment -> Type: Web app
 *      - Execute as: Me (tudev-ops@example.com)
 *      - Who has access: Anyone
 *   5. Copy the Web App URL (https://script.google.com/macros/s/.../exec)
 *      and add it in Vercel as GOOGLE_FORMS_WEBHOOK_URL
 */

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var expectedSecret = PropertiesService.getScriptProperties().getProperty("TUDEV_FORMS_WEBHOOK_SECRET");
    if (expectedSecret && payload.secret !== expectedSecret) {
      return jsonOut({ ok: false, error: "Invalid webhook secret." });
    }

    var title = String(payload.title || "TUDev Workshop RSVP").trim();
    var description = String(payload.description || "").trim();
    var includeFood = Boolean(payload.includeFoodQuestion);

    // 1. Create the Google Form natively in tudev-ops@example.com's Google Drive
    var form = FormApp.create(title);
    form.setTitle(title);
    if (description) {
      form.setDescription(description);
    }
    form.setAcceptingResponses(true);
    form.setCollectEmail(false);
    form.setAllowResponseEdits(true);

    // 2. Standard TUDev RSVP questions
    form.addTextItem()
      .setTitle("Full Name")
      .setRequired(true);

    var templeEmailValidation = FormApp.createTextValidation()
      .requireTextContainsPattern("@temple\\.edu\\s*$")
      .setHelpText("Please enter your Temple University email address (ending in @temple.edu).")
      .build();

    form.addTextItem()
      .setTitle("Temple Email (@temple.edu)")
      .setHelpText("Must use your Temple University email address (e.g., tux12345@temple.edu).")
      .setRequired(true)
      .setValidation(templeEmailValidation);

    form.addTextItem()
      .setTitle("Temple AccessNet Username (Optional)")
      .setHelpText("e.g., tux12345 — helps us log attendance cleanly for Suitable / STARS.")
      .setRequired(false);

    form.addTextItem()
      .setTitle("Major & Expected Graduation Year")
      .setHelpText("e.g., Computer Science, Class of 2028")
      .setRequired(false);

    form.addMultipleChoiceItem()
      .setTitle("Experience Level with This Topic")
      .setChoiceValues([
        "Complete Beginner",
        "Some Experience",
        "Intermediate",
        "Advanced",
      ])
      .setRequired(true);

    form.addParagraphTextItem()
      .setTitle("Any questions or specific topics you hope we cover?")
      .setRequired(false);

    if (includeFood) {
      form.addTextItem()
        .setTitle("Dietary Restrictions or Food Allergies")
        .setHelpText("Optional — share any allergies or dietary needs for refreshments.")
        .setRequired(false);
    }

    // 3. Auto-create & link a Google Sheet for responses under tudev-ops@example.com
    var sheetUrl = "";
    try {
      var ss = SpreadsheetApp.create(title + " (Responses)");
      form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
      sheetUrl = ss.getUrl();
    } catch (sheetErr) {
      // Non-fatal if Sheets quota or permission is skipped
    }

    // 4. Optional: move form into a specific TUDev Drive folder if TUDEV_FORMS_FOLDER_ID is set
    var folderId = PropertiesService.getScriptProperties().getProperty("TUDEV_FORMS_FOLDER_ID");
    if (folderId) {
      try {
        var folder = DriveApp.getFolderById(folderId);
        DriveApp.getFileById(form.getId()).moveTo(folder);
      } catch (folderErr) {
        // Non-fatal
      }
    }

    return jsonOut({
      ok: true,
      formId: form.getId(),
      title: title,
      responderUri: form.getPublishedUrl(),
      editUrl: form.getEditUrl(),
      sheetUrl: sheetUrl,
    });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doGet() {
  return jsonOut({
    ok: true,
    service: "TUDev Workshop RSVP Google Form Generator",
    owner: "tudev-ops@example.com",
  });
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
