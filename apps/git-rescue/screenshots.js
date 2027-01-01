/** Store screenshots for Git Rescue. Not part of the package. */
module.exports = {
  shots: [
    {
      name: '1-light',
      scheme: 'light',
      locale: 'en-US',
    },
    {
      name: '2-dark',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await page.type('input[type=search]', 'revert');
        await page.click('.scenario-row');
      },
    },
  ],
};
