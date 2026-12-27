using System;
using NuclearOptionAwacs;

void Is(string actual, string expected)
{
    if (actual != expected) throw new Exception($"expected '{expected}', got '{actual}'");
}

Is(Report.Braa(0, 0, 0, 1852).ToString(), "(0, 1)");
Is(Report.Braa(0, 0, 1852, 0).ToString(), "(90, 1)");
Is(Report.Braa(0, 0, 0, -1852).ToString(), "(180, 1)");
Is(Report.Braa(1852, 0, 0, 0).ToString(), "(270, 1)");
Is(Report.Line("hostile", "7", "Test", 1852, 304.8f, 0, false, 12, (0, 0)),
    "  hostile 7      Test                     brg 090 rng 1.0nm alt 1000ft x 1852 z 0 lost 12s");
Console.WriteLine("ok");
