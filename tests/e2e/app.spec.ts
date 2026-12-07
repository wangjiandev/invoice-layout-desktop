import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { _electron as electron, expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

test('launches the sandboxed desktop shell', async () => {
  const application = await electron.launch({ args: ['.'] });

  try {
    const page = await application.firstWindow();
    await expect(page.getByRole('heading', { name: '票据排版助手' })).toBeVisible();
    await page.screenshot({ path: 'test-results/app-shell.png', fullPage: true });
    const securitySurface = await page.evaluate(() => ({
      nodeProcess: typeof (globalThis as typeof globalThis & { process?: unknown }).process,
      apiKeys: Object.keys(
        (globalThis as typeof globalThis & { invoiceApp: Record<string, unknown> }).invoiceApp,
      ).sort(),
    }));

    expect(securitySurface.nodeProcess).toBe('undefined');
    expect(securitySurface.apiKeys).toEqual([
      'addCustomCategory',
      'discardGeneration',
      'getCustomCategories',
      'getLayoutSettings',
      'getReimbursementItems',
      'importDroppedPdfFiles',
      'listReimbursements',
      'openGeneratedPdf',
      'pickPdfFiles',
      'prepareGeneratedPdfs',
      'printGeneratedPdf',
      'readRegisteredPdf',
      'releaseRegisteredPdf',
      'saveGeneratedPdfs',
      'saveLayoutSettings',
      'saveReimbursement',
      'updateReimbursementStatus',
    ]);
  } finally {
    await application.close();
  }
});

test('creates, applies and persists a custom category', async () => {
  const testInfo = test.info();
  await mkdir(testInfo.outputDir, { recursive: true });
  const filePath = testInfo.outputPath('custom-categories.pdf');
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('Synthetic invoice 1');
  pdf.addPage().drawText('Synthetic invoice 2');
  await writeFile(filePath, await pdf.save());

  const withImportedInvoices = async (check: (page: Page) => Promise<void>) => {
    const application = await electron.launch({
      args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
    });
    try {
      await application.evaluate(({ dialog }, filePath) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
      }, filePath);
      const page = await application.firstWindow();
      await page.getByRole('button', { name: '选择 PDF' }).click();
      await expect(page.getByTestId('invoice-row')).toHaveCount(2);
      await check(page);
    } finally {
      await application.close();
    }
  };

  const name = '办公用品';
  await withImportedInvoices(async (page) => {
    const rows = page.getByTestId('invoice-row');
    const first = rows.nth(0);
    const firstCategory = first.getByLabel('custom-categories.pdf 分类');
    await firstCategory.selectOption({ label: '新增自定义分类…' });
    const nameField = first.getByRole('textbox', { name: '自定义分类名称' });
    await expect(nameField).toBeFocused();
    await nameField.fill('住宿');
    await first.getByRole('button', { name: '添加分类' }).click();
    await expect(first.getByRole('alert')).toHaveText('该名称已用于内置分类');
    await nameField.fill(` ${name} `);
    await nameField.press('Enter');
    await expect(firstCategory).toHaveValue(`custom:${name}`);

    const second = rows.nth(1);
    await second.getByLabel('custom-categories.pdf 分类').selectOption({ label: name });
    for (const [index, amount] of ['12.34', '10.20'].entries()) {
      const row = rows.nth(index);
      await row.getByLabel('custom-categories.pdf 金额').fill(amount);
      await row.getByRole('button', { name: '确认分类与金额' }).click();
    }
    const subtotal = page.locator('.category-stat').filter({ hasText: name });
    await expect(subtotal).toContainText('22.54');
    await expect(page.getByRole('button', { name: '生成 A4 PDF' })).toBeEnabled();
  });

  await withImportedInvoices(async (page) => {
    const category = page
      .getByTestId('invoice-row')
      .first()
      .getByLabel('custom-categories.pdf 分类');
    await category.selectOption({ label: name });
    await expect(category).toHaveValue(`custom:${name}`);
    await category.selectOption({ label: '新增自定义分类…' });
    await page.getByRole('textbox', { name: '自定义分类名称' }).fill(name);
    await page.getByRole('button', { name: '添加分类' }).click();
    await expect(page.getByRole('textbox', { name: '自定义分类名称' })).toHaveCount(0);
    await expect(category.locator(`option[value="custom:${name}"]`)).toHaveCount(1);
  });
});

test('saves a reimbursement and retains its details and status after restart', async () => {
  const testInfo = test.info();
  await mkdir(testInfo.outputDir, { recursive: true });
  const fileName = 'synthetic-claim.pdf';
  const filePath = testInfo.outputPath(fileName);
  const profile = testInfo.outputPath('profile');
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('Synthetic reimbursement, page 1');
  pdf.addPage().drawText('Synthetic reimbursement, page 2');
  await writeFile(filePath, await pdf.save());

  const application = await electron.launch({ args: ['.', `--user-data-dir=${profile}`] });
  try {
    const page = await application.firstWindow();
    const historyButton = page.getByRole('button', { name: '报销记录', exact: true });
    const saveButton = page.getByRole('button', { name: '保存本次报销' });
    const history = page.getByRole('dialog', { name: '报销记录' });
    await expect(saveButton).toBeDisabled();
    await historyButton.click();
    await expect(history.getByText('暂无报销记录')).toBeVisible();
    await history.getByRole('button', { name: '关闭' }).click();

    await application.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, filePath);
    await page.getByRole('button', { name: '选择 PDF' }).click();
    const rows = page.getByTestId('invoice-row');
    await expect(rows).toHaveCount(2);
    await expect(saveButton).toBeDisabled();
    for (const [index, amount] of ['10.10', '15.20'].entries()) {
      const row = rows.nth(index);
      await row.getByLabel(`${fileName} 分类`).selectOption('other');
      await row.getByLabel(`${fileName} 金额`).fill(amount);
      await row.getByRole('button', { name: '确认分类与金额' }).click();
    }
    await saveButton.click();
    const details = history.getByRole('table', { name: '票据明细' });
    await expect(details.getByRole('row')).toHaveCount(3);
    await expect(details.getByText('第 2/2 页')).toBeVisible();
    await expect(details.getByText('¥15.20', { exact: true })).toBeVisible();
    const list = history.getByRole('list', { name: '已保存的报销' });
    await expect(list.getByRole('button')).toHaveCount(1);
    await expect(list).toContainText('¥25.30');

    const status = history.getByLabel('报销状态');
    await expect(status).toHaveValue('pending');
    await status.selectOption('processing');
    await expect(list).toContainText('报销中');
    await status.selectOption('completed');
    await expect(list).toContainText('已完成');
    await history.getByRole('button', { name: '关闭' }).click();
    await page.getByRole('button', { name: '查看本次报销' }).click();
    await expect(list.getByRole('button')).toHaveCount(1);

    await history.getByRole('button', { name: '关闭' }).click();
    const first = rows.first();
    const amount = first.getByLabel(`${fileName} 金额`);
    await amount.fill('20.10');
    await amount.press('Enter');
    await first.getByRole('button', { name: '确认分类与金额' }).click();
    await saveButton.click();
    await expect(list.getByRole('button')).toHaveCount(2);
    await expect(status).toHaveValue('pending');
  } finally {
    await application.close();
  }

  const db = await readFile(testInfo.outputPath('profile', 'reimbursements.sqlite'));
  expect(db.subarray(0, 16).toString('ascii')).toBe('SQLite format 3\0');

  const reopened = await electron.launch({ args: ['.', `--user-data-dir=${profile}`] });
  try {
    const page = await reopened.firstWindow();
    await expect(page.getByText('还没有票据')).toBeVisible();
    await page.getByRole('button', { name: '报销记录', exact: true }).click();
    const history = page.getByRole('dialog', { name: '报销记录' });
    await history.getByRole('button', { name: /¥25\.30.*已完成/ }).click();
    await expect(history.getByLabel('报销状态')).toHaveValue('completed');
    await expect(history.getByRole('table').getByText('¥10.10', { exact: true })).toBeVisible();

    await history.getByRole('button', { name: '关闭' }).click();
    await reopened.evaluate(({ ipcMain }) => ipcMain.removeHandler('reimbursements:list'));
    await page.getByRole('button', { name: '报销记录', exact: true }).click();
    await expect(history.getByRole('alert')).toHaveText(
      '报销功能已更新，请退出并重新启动应用后再试。',
    );
  } finally {
    await reopened.close();
  }
});

test('keeps both sidebar actions in view while invoices and statistics scroll', async () => {
  const testInfo = test.info();
  await mkdir(testInfo.outputDir, { recursive: true });
  const fileName = 'scrolling.pdf';
  const filePath = testInfo.outputPath(fileName);
  const categories = Array.from({ length: 12 }, (_, index) => `测试分类 ${index + 1}`);
  const profile = testInfo.outputPath('profile');
  await mkdir(profile, { recursive: true });
  await writeFile(
    testInfo.outputPath('profile', 'preferences.json'),
    JSON.stringify({ customCategories: categories.map((name) => `custom:${name}`) }),
  );
  const pdf = await PDFDocument.create();
  for (const index of categories.keys()) pdf.addPage().drawText(`Synthetic invoice ${index + 1}`);
  await writeFile(filePath, await pdf.save());

  const application = await electron.launch({ args: ['.', `--user-data-dir=${profile}`] });
  try {
    const page = await application.firstWindow();
    await page.setViewportSize({ width: 1180, height: 696 });
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, filePath);
    await page.getByRole('button', { name: '选择 PDF' }).click();
    const rows = page.getByTestId('invoice-row');
    await expect(rows).toHaveCount(categories.length);
    for (const [index, label] of categories.entries()) {
      await rows.nth(index).getByLabel(`${fileName} 分类`).selectOption({ label });
    }

    const list = page.getByRole('region', { name: '票据列表' });
    const sidebar = page.getByRole('complementary', { name: '排版与统计' });
    const print = sidebar.getByRole('button', { name: '打印', exact: true });
    const generate = sidebar.getByRole('button', { name: '生成 A4 PDF' });
    await page.evaluate(() => window.scrollTo(0, 0));
    await list.evaluate((element) => element.scrollTo(0, 0));
    await expect(print).toBeInViewport({ ratio: 1 });
    await expect(generate).toBeInViewport({ ratio: 1 });

    await list.hover();
    await page.mouse.wheel(0, 1800);
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(generate).toBeInViewport({ ratio: 1 });

    await sidebar.getByRole('heading', { name: '排版设置' }).hover();
    await page.mouse.wheel(0, 1800);
    await expect(sidebar.getByText(categories.at(-1)!, { exact: true })).toBeInViewport({
      ratio: 1,
    });
    await expect(print).toBeInViewport({ ratio: 1 });
    await expect(generate).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  } finally {
    await application.close();
  }
});

test('can import the same PDF again after reopening the macOS window', async () => {
  test.skip(
    process.platform !== 'darwin',
    'Closing the last window quits the app on other platforms',
  );
  const testInfo = test.info();
  await mkdir(testInfo.outputDir, { recursive: true });
  const filePath = testInfo.outputPath('synthetic-invoice.pdf');
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('Synthetic invoice');
  await writeFile(filePath, await pdf.save());

  const application = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  });
  try {
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, filePath);

    const page = await application.firstWindow();
    await page.getByRole('button', { name: '选择 PDF' }).click();
    await expect(page.getByTestId('invoice-row')).toHaveCount(1);
    await page.getByRole('button', { name: '选择 PDF' }).click();
    await expect(page.getByText('忽略 1 份重复文件')).toBeVisible();

    await application.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      return new Promise<void>((resolve) => {
        window.once('closed', resolve);
        window.close();
      });
    });
    const [reopened] = await Promise.all([
      application.waitForEvent('window'),
      application.evaluate(({ app }) => app.emit('activate')),
    ]);

    await expect(reopened.getByText('还没有票据')).toBeVisible();
    await reopened.getByRole('button', { name: '选择 PDF' }).click();
    await expect(reopened.getByTestId('invoice-row')).toHaveCount(1);
  } finally {
    await application.close();
  }
});
