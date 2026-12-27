module Maze exposing (..)

{-| A small copy of a library, for the tests.

Each function has a twin that ends in `At` and takes the line of the call.
The build writes the twin in place of each function the program names, so every call carries its line.

-}

import Interop


type alias Action a =
    Interop.Action a


type alias Solution a =
    Interop.Solution a


program : Action a -> Solution a
program =
    Interop.program


andThen : (a -> Action b) -> Action a -> Action b
andThen =
    Interop.andThen


sequence : List (Action ()) -> Action ()
sequence =
    Interop.sequence


move : Action ()
move =
    moveAt 0


moveAt : Int -> Action ()
moveAt line =
    Interop.exec "move" line []
        |> Interop.map (always ())


turnLeft : Action ()
turnLeft =
    turnLeftAt 0


turnLeftAt : Int -> Action ()
turnLeftAt line =
    Interop.exec "turn_left" line []
        |> Interop.map (always ())


turnRight : Action ()
turnRight =
    turnRightAt 0


turnRightAt : Int -> Action ()
turnRightAt line =
    Interop.exec "turn_right" line []
        |> Interop.map (always ())


canMove : Action Bool
canMove =
    canMoveAt 0


canMoveAt : Int -> Action Bool
canMoveAt line =
    Interop.exec "can_move" line []
        |> Interop.map ((==) "true")
