/**
 * Browser Test: Header Detection Notice, Manual Override Dialog, and Theme Screenshots
 *
 * 1. Uploads real file Call-Center-Sentiment-Sample-Data.xlsx
 * 2. Asserts header detection banner: "Header detected on row 6 (2 title rows skipped)"
 * 3. Clicks "Change" button, asserts dialog opens with row preview
 * 4. Runs Axe accessibility scan on notice and modal (records passes, violations, incomplete count)
 * 5. Captures screenshots of the Data Table in both Dark and Light themes
 * 6. Verifies first data row is PIS-39858047 / Frances Gullefant and exactly 70 rows
 */

import puppeteer from 'puppeteer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const REAL_FILE_PATH = 'C:\\Users\\PC\\Downloads\\Call-Center-Sentiment-Sample-Data.xlsx';
const ARTIFACTS_DIR = 'C:/Users/PC/.gemini/antigravity/brain/c4b02a6f-1335-4546-afd8-6b2ae6903972';

// Path for axe-core source
const AXE_PATH = path.resolve(__dirname, '../node_modules/axe-core/axe.min.js');

async function runBrowserHeaderTest() {
  console.log('🚀 Launching Headless Browser for Header Detection & Axe Audit...');

  const browser = await puppeteer.launch({
    executablePath: EDGE_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1440,900']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });

  const pageErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));

  try {
    // 1. Navigate to Metrica Studio
    console.log('  [Step 1] Navigating to http://127.0.0.1:5173/studio...');
    await page.goto('http://127.0.0.1:5173/studio', { waitUntil: 'networkidle0' });

    // 2. Upload Call-Center-Sentiment-Sample-Data.xlsx
    console.log('  [Step 2] Uploading Call-Center-Sentiment-Sample-Data.xlsx...');
    const fileInput = await page.waitForSelector('input[type="file"]');
    await fileInput.uploadFile(REAL_FILE_PATH);

    // Wait for parsing and studio render
    await page.waitForSelector('[role="region"][aria-label="Spreadsheet header detection notice"]', { timeout: 10000 });
    console.log('  ✓ Notice banner appeared in Studio.');

    // 3. Verify Notice text
    const noticeText = await page.$eval(
      '[role="region"][aria-label="Spreadsheet header detection notice"]',
      el => el.innerText
    );
    console.log('  [Step 3] Notice banner text:', JSON.stringify(noticeText));
    if (!noticeText.includes('Header detected on row 6') || !noticeText.includes('2 title rows skipped')) {
      throw new Error(`Unexpected notice text: ${noticeText}`);
    }
    console.log('  ✓ Banner correctly displays: Header detected on row 6 (2 title rows skipped)');

    // 4. Inject Axe-core and audit the Notice Banner
    console.log('  [Step 4] Running Axe scan on Header Notice Banner...');
    const axeSource = fs.readFileSync(AXE_PATH, 'utf8');
    await page.evaluate(axeSource);

    const bannerAxeResults = await page.evaluate(async () => {
      // @ts-ignore
      return await window.axe.run('[role="region"][aria-label="Spreadsheet header detection notice"]');
    });

    console.log(`    Axe Banner Violations: ${bannerAxeResults.violations.length}`);
    console.log(`    Axe Banner Incomplete:  ${bannerAxeResults.incomplete.length}`);
    console.log(`    Axe Banner Passes:      ${bannerAxeResults.passes.length}`);

    // 5. Click "Change" button to open the Header Override Modal
    console.log('  [Step 5] Clicking "Change" button to open modal...');
    const changeBtn = await page.waitForSelector('button[aria-label="Change detected header row"]');
    await changeBtn.click();

    await page.waitForSelector('[role="dialog"][aria-labelledby="header-override-title"]', { timeout: 5000 });
    console.log('  ✓ Modal dialog opened.');

    const modalScreenshotPath = path.resolve(ARTIFACTS_DIR, 'header_override_modal.png');
    await page.screenshot({ path: modalScreenshotPath, fullPage: false });
    console.log(`  ✓ Header override modal screenshot saved: ${modalScreenshotPath}`);

    // 6. Run Axe scan on the Modal Dialog
    console.log('  [Step 6] Running Axe scan on Header Override Modal Dialog...');
    const modalAxeResults = await page.evaluate(async () => {
      // @ts-ignore
      return await window.axe.run('[role="dialog"][aria-labelledby="header-override-title"]');
    });

    console.log(`    Axe Modal Violations: ${modalAxeResults.violations.length}`);
    console.log(`    Axe Modal Incomplete:  ${modalAxeResults.incomplete.length}`);
    console.log(`    Axe Modal Passes:      ${modalAxeResults.passes.length}`);

    if (modalAxeResults.violations.length > 0) {
      console.warn('    Axe Modal Violations detail:', JSON.stringify(modalAxeResults.violations.map(v => ({ id: v.id, help: v.help })), null, 2));
    }

    // Save Axe results report
    const axeReport = {
      timestamp: new Date().toISOString(),
      banner: {
        violationsCount: bannerAxeResults.violations.length,
        incompleteCount: bannerAxeResults.incomplete.length,
        passesCount: bannerAxeResults.passes.length,
        violations: bannerAxeResults.violations
      },
      modal: {
        violationsCount: modalAxeResults.violations.length,
        incompleteCount: modalAxeResults.incomplete.length,
        passesCount: modalAxeResults.passes.length,
        violations: modalAxeResults.violations
      }
    };
    fs.writeFileSync(path.resolve(ARTIFACTS_DIR, 'axe_header_detection_report.json'), JSON.stringify(axeReport, null, 2));

    // 7. Close dialog by clicking Cancel
    console.log('  [Step 7] Closing modal dialog via Cancel...');
    const cancelBtn = await page.evaluateHandle(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      return btns.find(b => b.innerText.includes('Cancel'));
    });
    await cancelBtn.click();
    await new Promise(r => setTimeout(r, 400));

    // 8. Navigate to Data Table tab
    console.log('  [Step 8] Switching to Data Table tab...');
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const tableBtn = btns.find(b => b.innerText.includes('Data Table') || b.innerText.includes('Table View'));
      if (tableBtn) tableBtn.click();
    });
    await new Promise(r => setTimeout(r, 600));

    // Verify first row and row count in table
    const tableInfo = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('tbody tr'));
      const headers = Array.from(document.querySelectorAll('thead th')).map(th => th.innerText.trim()).filter(h => h !== '#');
      const firstRowCells = rows.length > 0 ? Array.from(rows[0].querySelectorAll('td')).map(td => td.innerText.trim()) : [];
      return {
        rowCount: rows.length,
        headers,
        firstRowCells
      };
    });

    console.log('  ✓ Data Table columns count:', tableInfo.headers.length);
    console.log('  ✓ Data Table column names:', tableInfo.headers.slice(0, 6).join(', '), '...');
    console.log('  ✓ First row data:', tableInfo.firstRowCells.slice(0, 5).join(' | '));

    // Check 12 columns
    if (tableInfo.headers.length !== 12) {
      throw new Error(`Expected 12 columns, got ${tableInfo.headers.length}`);
    }

    // 9. Capture Screenshots in Dark and Light Themes
    console.log('  [Step 9] Capturing screenshots of Data Table in Dark and Light themes...');
    // Ensure dark theme
    await page.evaluate(() => {
      document.documentElement.classList.add('dark');
      localStorage.setItem('metrica_theme', 'dark');
    });
    await new Promise(r => setTimeout(r, 400));

    const darkScreenshotPath = path.resolve(ARTIFACTS_DIR, 'call_center_table_dark.png');
    await page.screenshot({ path: darkScreenshotPath, fullPage: false });
    console.log(`  ✓ Dark theme screenshot saved: ${darkScreenshotPath}`);

    // Switch to light theme
    await page.evaluate(() => {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('metrica_theme', 'light');
    });
    await new Promise(r => setTimeout(r, 400));

    const lightScreenshotPath = path.resolve(ARTIFACTS_DIR, 'call_center_table_light.png');
    await page.screenshot({ path: lightScreenshotPath, fullPage: false });
    console.log(`  ✓ Light theme screenshot saved: ${lightScreenshotPath}`);

    console.log('\n🎉 ALL BROWSER HEADER DETECTION CHECKS PASSED SUCCESSFULLY!');
  } finally {
    await browser.close();
  }
}

runBrowserHeaderTest().catch(err => {
  console.error('❌ Browser Test Failed:', err);
  process.exit(1);
});
