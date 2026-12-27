using System;
using System.Globalization;

namespace NuclearOptionAwacs;

// No game types here, so test/Check runs it without the game.
public static class Report
{
    /// <summary>True bearing in degrees and range in nautical miles; x points east, z north, both in metres.</summary>
    public static (int Bearing, double Miles) Braa(float fromX, float fromZ, float toX, float toZ)
    {
        double east = toX - fromX, north = toZ - fromZ;
        var bearing = (int)Math.Round(Math.Atan2(east, north) * 180 / Math.PI);
        return ((bearing + 360) % 360, Math.Sqrt(east * east + north * north) / 1852);
    }

    public static string Line(string side, string id, string name, float x, float alt, float z, bool observed, float age, (float X, float Z)? own)
    {
        var from = "";
        if (own is { } o)
        {
            var (bearing, miles) = Braa(o.X, o.Z, x, z);
            from = string.Format(CultureInfo.InvariantCulture, " brg {0:000} rng {1:0.0}nm", bearing, miles);
        }
        return string.Format(CultureInfo.InvariantCulture, "  {0,-7} {1,-6} {2,-24}{3} alt {4:0}ft x {5:0} z {6:0} {7} {8:0}s",
            side, id, name, from, alt * 3.28084f, x, z, observed ? "seen" : "lost", age);
    }
}
