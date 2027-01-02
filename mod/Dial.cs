using System;

namespace NuclearOptionAwacs;

/// <summary>The wheel without the game: which entry a direction points at, and what holding or tapping its button does.</summary>
public static class Dial
{
    /// <summary>Entry 0 is at the top, then clockwise; x to the right, y up. -1 while the pointer rests in the middle.</summary>
    public static int Sector(double x, double y, int count)
    {
        if (count < 1 || x * x + y * y < 0.25) return -1;
        var turn = Math.Atan2(x, y) / (2 * Math.PI);
        return ((int)Math.Round(turn * count) % count + count) % count;
    }

    /// <summary>
    /// What the cockpit box says, the page's problem first; empty or null: no box. The open wheel has it say the status in
    /// any case, as its entries may depend on it.
    /// </summary>
    /// <param name="on">The player wants the box.</param>
    /// <param name="heard">A scope has reported before.</param>
    public static string Box(bool on, bool wheel, bool connected, bool heard, string problem, string picture)
    {
        if (!on && !wheel) return null;
        if (!on) picture = null;
        if (!connected) return heard || wheel ? "Scope not connected" : null;
        if (string.IsNullOrEmpty(problem)) return picture;
        return string.IsNullOrEmpty(picture) ? problem : problem + "\n" + picture;
    }
}

/// <summary>Your aircraft was destroyed and you have no new one yet.</summary>
public sealed class Wreck
{
    public bool Is { get; private set; }
    /// <param name="alive">Your aircraft, null while you have none.</param>
    public bool Update(bool? alive) => Is = alive is bool a ? !a : Is;
    public void Forget() => Is = false;
}

public sealed class Grip
{
    public enum Act { None, Open, Choose }
    /// <summary>Held for less, it was tapped and the wheel stays open.</summary>
    private const double Tap = 0.25;
    private double since;
    private bool latched, was;

    public bool Open { get; private set; }

    public Act Update(bool held, double now)
    {
        bool pressed = held && !was, released = !held && was;
        was = held;
        if (!Open)
        {
            if (!pressed) return Act.None;
            Open = true;
            latched = false;
            since = now;
            return Act.Open;
        }
        if (latched ? !pressed : !released) return Act.None;
        if (!latched && now - since < Tap) { latched = true; return Act.None; }
        Open = false;
        return Act.Choose;
    }

    /// <summary>Keeps it open after a choice, for the next ring.</summary>
    public void Stay() { Open = true; latched = true; }

    /// <summary>Shut from outside; held: the button is down right now, and opens nothing until pressed again.</summary>
    public void Close(bool held) => (Open, was) = (false, held);
}
