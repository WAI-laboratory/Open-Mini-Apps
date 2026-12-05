/** Store screenshots for Dev Tools. Not part of the package. */
module.exports = {
  shots: [
    {
      name: '1-json',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await page.type('textarea', '{"name":"Snapnote","tools":["units","countdowns"],"offline":true,"version":1}');
        await page.click('.options input[type=checkbox]');
      },
    },
    {
      name: '2-jwt',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        const chips = await page.$$('.mk-chip');
        await chips[4].click();
        await page.type('textarea', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFkYSBMb3ZlbGFjZSIsImlhdCI6MTc2NDcyMDAwMCwiZXhwIjoxOTIyNDAwMDAwfQ.signature');
      },
    },
  ],
};
