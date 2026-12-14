using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Листок")]
[assembly: AssemblyDescription("Личная канбан-доска для ПК")]
[assembly: AssemblyProduct("Листок")]
[assembly: AssemblyVersion("1.0.0.0")]

internal static class ListokLauncher
{
    private const string BoardUrl = "https://cfivti.github.io/listok-kanban/?desktop=1";

    [STAThread]
    private static void Main()
    {
        try
        {
            string browser = FindBrowser();
            ProcessStartInfo launch;
            if (browser == null)
            {
                launch = new ProcessStartInfo(BoardUrl) { UseShellExecute = true };
            }
            else
            {
                var area = Screen.PrimaryScreen.WorkingArea;
                int width = Math.Min(1800, area.Width);
                int height = Math.Min(1080, area.Height);
                launch = new ProcessStartInfo(browser)
                {
                    Arguments = String.Format("--app=\"{0}\" --window-size={1},{2}", BoardUrl, width, height),
                    UseShellExecute = false
                };
            }

            using (Process.Start(launch)) { }
        }
        catch (Exception exception)
        {
            MessageBox.Show("Не удалось открыть «Листок».\n" + exception.Message, "Листок",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static string FindBrowser()
    {
        string[] folders =
        {
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86)
        };
        string[] browsers =
        {
            @"Google\Chrome\Application\chrome.exe",
            @"Microsoft\Edge\Application\msedge.exe"
        };
        foreach (string browser in browsers)
        {
            foreach (string folder in folders)
            {
                if (String.IsNullOrEmpty(folder)) continue;
                string path = Path.Combine(folder, browser);
                if (File.Exists(path)) return path;
            }
        }
        return null;
    }
}
